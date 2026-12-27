import dotenv from "dotenv";
dotenv.config();
import nodemailer from "nodemailer";
import { getOrCreateTransporter } from "../../src/lib/emailTransporter";
import { EmailTemplates, type PaymentReceiptTemplateData } from "../templates/emailTemplates";
import { canUseDevelopmentEmailPreview } from "../../src/lib/security/otpSecurity";
import { getSmtpCredentials } from "../../src/lib/security/emailConfiguration";
import { resolveAppBaseUrl } from "../../src/lib/security/appBaseUrl";

interface SmtpAccount {
  user: string;
  pass: string;
  host: string;
  port: number;
  secure: boolean;
  isPrimary: boolean;
}

export class EmailService {
  private static roundRobinIndex = 0;

  /**
   * Helper to retrieve all configured SMTP sender accounts for Round-Robin distribution
   */
  private static getSmtpAccounts(): SmtpAccount[] {
    const accounts: SmtpAccount[] = [];
    const defaultHost = process.env.SMTP_HOST || "smtp.gmail.com";
    const rawPort = process.env.SMTP_PORT || "465";
    const defaultPort = parseInt(rawPort, 10);
    const defaultSecure = process.env.SMTP_SECURE === "true" || (rawPort === "465" && process.env.SMTP_SECURE !== "false");

    // Primary SMTP User
    const primaryCredentials = getSmtpCredentials(
      process.env.SMTP_USER,
      process.env.SMTP_PASS
    );
    if (primaryCredentials) {
      accounts.push({
        user: primaryCredentials.user,
        pass: primaryCredentials.password,
        host: defaultHost,
        port: defaultPort,
        secure: defaultSecure,
        isPrimary: true,
      });
    }

    // Additional Round-Robin Accounts (GMAIL_USER_1, GMAIL_USER_2, etc.)
    for (let i = 1; i <= 5; i++) {
      const u = process.env[`GMAIL_USER_${i}`] || process.env[`SMTP_USER_${i}`];
      const p = process.env[`GMAIL_APP_PASSWORD_${i}`] || process.env[`SMTP_PASS_${i}`];
      if (u && p) {
        accounts.push({
          user: u,
          pass: p,
          host: defaultHost,
          port: defaultPort,
          secure: defaultSecure,
          isPrimary: false,
        });
      }
    }

    return accounts;
  }

  /**
   * Sends verification email through configured SMTP/Resend providers.
   */
  public static async sendVerificationOTP(
    email: string,
    otp: string,
    redirectTo?: string,
    baseUrl?: string
  ): Promise<{ success: boolean; previewUrl?: string }> {
    const appBaseUrl = (baseUrl || "").trim().replace(/\/+$/, "") || resolveAppBaseUrl();
    let redirectUrl = `${appBaseUrl}/auth/verify?email=${encodeURIComponent(email)}&otp=${encodeURIComponent(otp)}`;
    if (redirectTo) {
      redirectUrl += `&redirectTo=${encodeURIComponent(redirectTo)}`;
    }

    const { subject, html } = EmailTemplates.getOTPVerificationTemplate({
      email,
      otp,
      redirectUrl,
    });

    return this.deliver(email, {
      subject,
      html,
      text: `Your MakeMistakes verification code is: ${otp}\n\nClick the link below to verify your account:\n${redirectUrl}\n\nThis code expires in 10 minutes. If you did not request this code, please ignore this email.`,
    });
  }

  /**
   * Sends the code for setting a new password. It carries no link, so the code
   * only works for someone who already has the reset page open.
   */
  public static async sendPasswordResetCode(
    email: string,
    code: string
  ): Promise<{ success: boolean; previewUrl?: string }> {
    return this.deliver(email, EmailTemplates.getPasswordResetTemplate({ code }));
  }

  public static async sendPaymentReceipt(
    email: string,
    data: Omit<PaymentReceiptTemplateData, "receiptUrl">
  ): Promise<{ success: boolean; previewUrl?: string }> {
    const receiptUrl = `${resolveAppBaseUrl()}/dashboard/billing/receipt/${encodeURIComponent(data.orderId)}`;
    return this.deliver(email, EmailTemplates.getPaymentReceiptTemplate({ ...data, receiptUrl }));
  }

  public static async sendPlanEnding(
    email: string,
    data: { planName: string; endsAt: Date }
  ): Promise<{ success: boolean; previewUrl?: string }> {
    const billingUrl = `${resolveAppBaseUrl()}/dashboard/billing`;
    return this.deliver(email, EmailTemplates.getPlanEndingTemplate({ ...data, billingUrl }));
  }

  /** A short plain message. `path` is a page on this site. */
  public static async sendNotice(
    email: string,
    data: { subject: string; lines: string[]; action?: { label: string; path: string } }
  ): Promise<{ success: boolean; previewUrl?: string }> {
    const action = data.action && {
      label: data.action.label,
      url: `${resolveAppBaseUrl()}${data.action.path}`,
    };
    return this.deliver(email, EmailTemplates.getNoticeTemplate({ ...data, action }));
  }

  /**
   * Delivers one message, trying every configured provider in turn.
   */
  private static async deliver(
    email: string,
    { subject, html, text }: { subject: string; html: string; text: string }
  ): Promise<{ success: boolean; previewUrl?: string }> {
    const smtpAccounts = this.getSmtpAccounts();

    // Aggregated provider failures for server-side diagnostics. Never exposed to
    // the client (publicOtpError hides provider detail by design). Logs only
    // non-sensitive identifiers: provider name, SMTP account index, HTTP status,
    // and a sanitized error code. Full addresses and raw error messages are
    // never logged.
    const providerFailures: string[] = [];
    const sanitizeCode = (value: unknown): string => {
      if (value === undefined || value === null || value === "" || value === "provider error") {
        return "unknown";
      }
      return String(value);
    };
    const recordFailure = (label: string, code?: unknown) => {
      providerFailures.push(`${label}: code=${sanitizeCode(code)}`);
    };

    // 1. Round-Robin Custom Gmail / SMTP Transports (Delivers to ANY email address)
    if (smtpAccounts.length > 0) {
      // Round-robin: start at the current pointer but try EVERY configured account
      // so a single unhealthy SMTP account cannot block delivery when others are
      // available (e.g. one revoked Gmail app password while others are valid).
      const start = this.roundRobinIndex % smtpAccounts.length;
      this.roundRobinIndex = (start + 1) % smtpAccounts.length;
      const orderedAccounts = [
        ...smtpAccounts.slice(start),
        ...smtpAccounts.slice(0, start),
      ];

      for (let i = 0; i < orderedAccounts.length; i++) {
        const selectedAccount = orderedAccounts[i];
        try {
          const transporter = getOrCreateTransporter({
            host: selectedAccount.host,
            port: selectedAccount.port,
            secure: selectedAccount.secure,
            auth: {
              user: selectedAccount.user,
              pass: selectedAccount.pass,
            },
            connectionTimeout: 8000,
            greetingTimeout: 8000,
            socketTimeout: 10000,
          });

          const fromAddress = selectedAccount.isPrimary
            ? process.env.SMTP_FROM || `"MakeMistakes Team" <${selectedAccount.user}>`
            : `"MakeMistakes Team" <${selectedAccount.user}>`;

          await transporter.sendMail({
            from: fromAddress,
            replyTo: process.env.REPLY_TO || "support@makemistakes.in",
            to: email,
            subject,
            text,
            html,
          });

          console.log(`[SMTP Success] Email sent using configured SMTP.`);
          return { success: true };
        } catch (err: unknown) {
          const code = err instanceof Error && "code" in err ? err.code : "provider error";
          console.warn(`[SMTP Warning] SMTP account #${i} delivery failed (code=${sanitizeCode(code)})`);
          recordFailure(`SMTP account #${i}`, code);
        }
      }
    }

    // 2. Resend API Integration
    const resendApiKey = process.env.RESEND_API_KEY;
    if (resendApiKey) {
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: process.env.RESEND_FROM || "MakeMistakes Team <onboarding@resend.dev>",
            reply_to: process.env.REPLY_TO || "support@makemistakes.in",
            to: [email],
            subject,
            html,
          }),
        });

        const resData = await response.json();
        if (response.ok && resData.id) {
          console.log("[Resend API Success] Verification email accepted.");
          return { success: true };
        }
        console.warn(`[Resend API Error Notice] status=${response.status}`);
        recordFailure("Resend API", response.status);
      } catch {
        console.warn("[Resend API] delivery failed (network/connectivity error)");
        recordFailure("Resend API");
      }
    }

    if (canUseDevelopmentEmailPreview(process.env)) {
      try {
        const testAccount = await nodemailer.createTestAccount();
        const etherealTransporter = getOrCreateTransporter({
          host: "smtp.ethereal.email",
          port: 587,
          secure: false,
          auth: { user: testAccount.user, pass: testAccount.pass },
        });
        const info = await etherealTransporter.sendMail({
          from: process.env.SMTP_FROM || `"MakeMistakes Team" <Support@makemistakes.in>`,
          to: email,
          subject,
          html,
        });
        return { success: true, previewUrl: nodemailer.getTestMessageUrl(info) || undefined };
      } catch {
        console.error("Development test-email delivery failed (provider error suppressed)");
      }
    }

    console.error(
      `[EmailDeliveryFailed] Email delivery failed; provider failures: ${providerFailures.join(" | ") || "none configured"}`
    );
    throw new Error("EMAIL_DELIVERY_FAILED: Unable to send verification email.");
  }
}

export const sendVerificationOTP = EmailService.sendVerificationOTP.bind(EmailService);
