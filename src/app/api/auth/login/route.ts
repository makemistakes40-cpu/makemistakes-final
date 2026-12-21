import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@backend/lib/prisma";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import {
  SESSION_COOKIE_NAME,
  SESSION_EXPIRY_MS,
  signSessionToken,
} from "@/lib/authSession";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawEmail = body?.email;
    const rawPassword = body?.password;

    const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
    const password = typeof rawPassword === "string" ? rawPassword : "";

    if (!email || !/\S+@\S+\.\S+/.test(email) || !password) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Email and password are required." },
          { status: 400 }
        )
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        role: true,
        name: true,
        passwordHash: true,
      },
    });

    if (!user) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Invalid email or password." },
          { status: 401 }
        )
      );
    }

    if (!user.passwordHash) {
      return applyNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message:
              "No password is set for this account yet. Please continue with Google or sign up to set a password.",
          },
          { status: 400 }
        )
      );
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Invalid email or password." },
          { status: 401 }
        )
      );
    }

    const token = signSessionToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    const response = NextResponse.json({
      success: true,
      authenticated: true,
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      },
    });

    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(SESSION_EXPIRY_MS / 1000),
    });

    return applyNoStoreHeaders(response);
  } catch (error) {
    console.error("Password login failed:", error);
    return applyNoStoreHeaders(
      NextResponse.json(
        { success: false, message: "Unable to sign in right now. Please try again." },
        { status: 500 }
      )
    );
  }
}
