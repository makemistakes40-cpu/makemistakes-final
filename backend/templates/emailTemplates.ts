/**
 * MakeMistakes Email Templates Engine
 * Decoupled HTML templates for OTP verification, welcome onboarding, and password resets.
 */

export interface OTPTemplateData {
  email: string;
  otp: string;
  redirectUrl: string;
}

export interface WelcomeTemplateData {
  userName: string;
  dashboardUrl: string;
}

export interface ResetPasswordTemplateData {
  code: string;
}

export class EmailTemplates {
  /**
   * 6-digit OTP Verification HTML Template
   */
  public static getOTPVerificationTemplate({ email, otp, redirectUrl }: OTPTemplateData): { subject: string; html: string } {
    return {
      subject: `${otp} is your MakeMistakes Verification Code`,
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Verify your MakeMistakes account</title>
        </head>
        <body style="margin: 0; padding: 0; background-color: #09090b; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f4f4f5;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #09090b; padding: 40px 20px;">
            <tr>
              <td align="center">
                <table role="presentation" width="100%" style="max-width: 480px; background-color: #18181b; border-radius: 12px; border: 1px solid #27272a; padding: 36px; text-align: left;">
                  <tr>
                    <td style="padding-bottom: 24px;">
                      <span style="font-size: 18px; font-weight: 700; letter-spacing: -0.5px; color: #f59e0b; font-family: monospace;">MakeMistakes</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="font-size: 14px; line-height: 22px; color: #d4d4d8;">
                      <p style="margin: 0 0 16px 0;">Hello,</p>
                      <p style="margin: 0 0 24px 0;">Use the following 6-digit security code or click the button below to verify your account:</p>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding: 10px 0 24px 0;">
                      <div style="display: inline-block; background-color: #09090b; border: 1px solid #3f3f46; border-radius: 8px; padding: 16px 32px; font-family: monospace; font-size: 32px; font-weight: 800; letter-spacing: 10px; color: #f59e0b;">
                        ${otp}
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding: 0 0 28px 0;">
                      <a href="${redirectUrl}" target="_blank" style="display: inline-block; background-color: #f59e0b; color: #09090b; font-family: sans-serif; font-size: 14px; font-weight: 700; text-decoration: none; padding: 12px 28px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.2);">
                        Verify Email &amp; Complete Login &rarr;
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td style="font-size: 13px; line-height: 20px; color: #a1a1aa;">
                      <p style="margin: 0 0 16px 0;">This code expires in <strong>10 minutes</strong>.</p>
                      <p style="margin: 0 0 24px 0;">If you did not request this email, please ignore it.</p>
                      <p style="margin: 0; color: #71717a;">Regards,<br><strong style="color: #d4d4d8;">MakeMistakes Team</strong></p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `,
    };
  }

  /**
   * Password reset code
   */
  public static getPasswordResetTemplate({ code }: ResetPasswordTemplateData): {
    subject: string;
    html: string;
    text: string;
  } {
    return {
      subject: "Reset your MakeMistakes password",
      text: `Your code to reset your MakeMistakes password is: ${code}\n\nIt works for 10 minutes. If you didn't ask for this, ignore this email and your password stays the same.\n\nNever share this code with anyone.`,
      html: `
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Reset your MakeMistakes password</title>
        </head>
        <body style="margin: 0; padding: 0; background-color: #faf9f5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #18181b;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #faf9f5; padding: 40px 20px;">
            <tr>
              <td align="center">
                <table role="presentation" width="100%" style="max-width: 480px; background-color: #ffffff; border-radius: 12px; border: 1px solid #e4e4e7; padding: 32px; text-align: left;">
                  <tr>
                    <td style="padding-bottom: 20px; font-size: 18px; font-weight: 700;">Make<span style="color: #0c199d;">Mistakes</span></td>
                  </tr>
                  <tr>
                    <td style="font-size: 15px; line-height: 23px; color: #3f3f46; padding-bottom: 20px;">Enter this code to set a new password:</td>
                  </tr>
                  <tr>
                    <td style="padding-bottom: 20px; font-family: monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #0c199d;">${code}</td>
                  </tr>
                  <tr>
                    <td style="font-size: 13px; line-height: 20px; color: #52525b;">
                      <p style="margin: 0 0 12px 0;">It works for 10 minutes. Never share it with anyone.</p>
                      <p style="margin: 0;">If you didn't ask for this, ignore this email and your password stays the same.</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `,
    };
  }

  /**
   * Welcome Onboarding HTML Template
   */
  public static getWelcomeTemplate({ userName, dashboardUrl }: WelcomeTemplateData): { subject: string; html: string } {
    return {
      subject: "Welcome to MakeMistakes — Build Real Systems",
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <title>Welcome to MakeMistakes</title>
        </head>
        <body style="margin: 0; padding: 0; background-color: #09090b; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #f4f4f5;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding: 40px 20px;">
            <tr>
              <td align="center">
                <table role="presentation" width="100%" style="max-width: 480px; background-color: #18181b; border-radius: 12px; border: 1px solid #27272a; padding: 36px;">
                  <tr>
                    <td style="padding-bottom: 16px;">
                      <h2 style="color: #f59e0b; font-family: monospace; margin: 0;">Welcome, ${userName}!</h2>
                    </td>
                  </tr>
                  <tr>
                    <td style="font-size: 14px; line-height: 22px; color: #d4d4d8;">
                      <p>Your account has been verified. You can start with your first product now.</p>
                      <div style="text-align: center; margin: 28px 0;">
                        <a href="${dashboardUrl}" style="background-color: #f59e0b; color: #09090b; font-weight: bold; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
                          Open MakeMistakes &rarr;
                        </a>
                      </div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `,
    };
  }

  public static getPaymentReceiptTemplate(data: PaymentReceiptTemplateData): EmailContent {
    const amount = formatRupees(data.amountInPaise);
    const lines = [
      `We received your payment of ${amount} for the ${data.planName} plan.`,
      ...(data.planEndsAt
        ? [`Your plan runs until ${formatDate(data.planEndsAt)}. It doesn't renew by itself, so you won't be charged again.`]
        : []),
      `Order: ${data.orderId}. Paid on ${formatDate(data.paidAt)}.`,
    ];
    return simpleEmail("Your MakeMistakes receipt", lines, {
      label: "Open your receipt",
      url: data.receiptUrl,
    });
  }

  public static getPlanEndingTemplate(data: PlanEndingTemplateData): EmailContent {
    return simpleEmail(`Your ${data.planName} plan ends on ${formatDate(data.endsAt)}`, [
      `Your ${data.planName} plan ends on ${formatDate(data.endsAt)}. It doesn't renew by itself.`,
      "Your projects and portfolio stay safe either way. If you buy again before it ends, the new days are added to the days you have left.",
    ], { label: "See plans", url: data.billingUrl });
  }

  public static getNoticeTemplate(data: {
    subject: string;
    lines: string[];
    action?: { label: string; url: string };
  }): EmailContent {
    return simpleEmail(data.subject, data.lines, data.action);
  }
}

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

export interface PaymentReceiptTemplateData {
  orderId: string;
  planName: string;
  amountInPaise: number;
  paidAt: Date;
  planEndsAt: Date | null;
  receiptUrl: string;
}

export interface PlanEndingTemplateData {
  planName: string;
  endsAt: Date;
  billingUrl: string;
}

function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" }).format(date);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function simpleEmail(
  subject: string,
  lines: string[],
  action?: { label: string; url: string }
): EmailContent {
  const body = lines
    .map((line) => `<p style="margin: 0 0 14px 0;">${escapeHtml(line)}</p>`)
    .join("");
  const button = action
    ? `<p style="margin: 22px 0 0 0;"><a href="${escapeHtml(action.url)}" style="display: inline-block; background-color: #0c199d; color: #ffffff; font-weight: 600; text-decoration: none; padding: 11px 22px; border-radius: 8px;">${escapeHtml(action.label)}</a></p>`
    : "";
  return {
    subject,
    text: [...lines, ...(action ? [`${action.label}: ${action.url}`] : [])].join("\n\n"),
    html: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #faf9f5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #18181b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #faf9f5; padding: 40px 20px;">
    <tr><td align="center">
      <table role="presentation" width="100%" style="max-width: 480px; background-color: #ffffff; border-radius: 12px; border: 1px solid #e4e4e7; padding: 32px; text-align: left;">
        <tr><td style="padding-bottom: 20px; font-size: 18px; font-weight: 700;">Make<span style="color: #0c199d;">Mistakes</span></td></tr>
        <tr><td style="font-size: 15px; line-height: 23px; color: #3f3f46;">${body}${button}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
  };
}
