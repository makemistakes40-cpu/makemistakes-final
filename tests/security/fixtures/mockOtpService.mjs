// Stub OTPService for authentication route regression tests.
// Tests control the OTP verification outcome via globalThis.__authOtpVerify.
export const OTPService = {
  async verifyOTP() {
    const outcome = globalThis.__authOtpVerify;
    if (!outcome) return { success: false, verified: false, message: "Not configured" };
    return outcome;
  },
  async sendOTP() {
    return { success: true, message: "Sent" };
  },
  async resendOTP() {
    return { success: true, message: "Sent" };
  },
  generateOTP() {
    return "123456";
  },
};
