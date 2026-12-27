# MakeMistakes

Students and freshers learn how a product is made from start to finish, to land an internship or to start a company. They take one product from a real problem to launch and do a small piece of the work of all 14 roles behind it. Nobody writes code in MakeMistakes: students make the decisions, Nova (the AI mentor) reviews them, and an AI building tool outside MakeMistakes can turn them into a live site.

## How a project works

1. Discover, 2. Research, 3. Design, 4. Plan: the student works out the product.
5. Build: 14 roles in seven stages (`src/lib/roles/guide.ts`). Each role has one task, reviewed by Nova. Reviews are free; questions to Nova use credits (shown to students as a number of questions, see `src/lib/plans.ts`).
6. Product file: all accepted work on one page.
7. Go live, optional: instructions for an AI building tool, and a check of the live link.

Two finished products with a confirmed link in one domain can be sent for the startup check, which a person marks.

---

## 🛠️ Technology Stack

- **Framework**: [Next.js 16.2.10](https://nextjs.org/) (App Router, Turbopack)
- **Language**: [TypeScript 5](https://www.typescriptlang.org/)
- **Styling**: [Tailwind CSS v4](https://tailwindcss.com/) & Vanilla CSS Tokens
- **Icons**: [Lucide React](https://lucide.dev/)
- **Animations**: [Framer Motion](https://www.framer.com/motion/)

---

## 🚀 Getting Started

### Prerequisites

Ensure you have **Node.js 18+** installed.

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/makemistakes40-cpu/mmp.git
   cd mmp
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Start the local development server:**
   ```bash
   npm run dev
   ```

4. **Open in browser:**
   Navigate to [http://localhost:3000](http://localhost:3000).

---

## 🔐 Required Security Configuration

Configure these values in the server environment before starting the application:

- `JWT_ACCESS_SECRET`: a private, randomly generated secret with at least 32 bytes. Keep the same value across application instances and restarts.
- `GITHUB_TOKEN_ENCRYPTION_KEY`, `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`: only used to disconnect GitHub accounts that were connected before the code editor was removed. The Vercel connection also uses the encryption key when `VERCEL_TOKEN_ENCRYPTION_KEY` isn't set, so keep it.

Generate secret values with a trusted password manager or a cryptographically secure random generator. Do not commit them, expose them through `NEXT_PUBLIC_*` variables, or include them in logs. Changing `JWT_ACCESS_SECRET` invalidates existing sessions; deploy a replacement value during a planned maintenance window and require users to sign in again. Tokens created with the former hardcoded development key are not accepted. Changing `GITHUB_TOKEN_ENCRYPTION_KEY` makes previously encrypted GitHub tokens unreadable; revoke and reconnect those accounts or perform a controlled re-encryption migration before rotating it.

Run the isolated security-helper tests with `node --test tests/security/security.test.mjs`.

### MongoDB Atlas DNS configuration

Local development uses the configured `DNS_SERVERS` list when provided, or falls back to
`8.8.8.8`, `1.1.1.1`, and `8.8.4.4` outside production. Production preserves the deployment
platform's DNS settings by default. To explicitly configure resolvers, set `DNS_SERVERS` to a
comma-separated list; `DNS_FALLBACK=true` opts production into the local fallback list.
`DISABLE_CUSTOM_DNS=true` or `DNS_FALLBACK=false` leaves the system resolver untouched.

Use the DNS settings appropriate for the host or VPC; do not override managed production DNS
unless the deployment environment requires it.

### Email and payment configuration

- Production OTP delivery requires a working `SMTP_USER`/`SMTP_PASS` (and optional `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`) or `RESEND_API_KEY` with `RESEND_FROM`. Ethereal previews are available only in local development.
- Production checkout requires `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`. Missing gateway configuration or order creation failures stop checkout; production does not fall back to sandbox.
- Cashfree is the preferred gateway. When `CASHFREE_APP_ID` and `CASHFREE_SECRET_KEY` are configured, order creation uses Cashfree hosted checkout instead of Razorpay. Webhooks verify their signature using `CASHFREE_SECRET_KEY` (the API Secret Key) over `x-webhook-timestamp` concatenated with the raw body; `CASHFREE_ENV` must be `PRODUCTION` (default `TEST`).
- Local payment simulation requires both `PAYMENT_SANDBOX_ENABLED=true` and a dedicated `PAYMENT_SANDBOX_SECRET` of at least 32 bytes. Sandbox mode is rejected in production and must never be enabled in a production environment.
- Razorpay webhook configuration must use the exact webhook signing secret configured in the Razorpay dashboard. Never reuse the JWT signing secret.

---

## 🔒 License

MIT License © 2026 MakeMistakes. All rights reserved.
