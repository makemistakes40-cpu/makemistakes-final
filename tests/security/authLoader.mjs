// Thin test loader: reuses the project routeTestLoader and additionally maps
// the statically-imported @backend/services/otp.service to the auth stub.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
// Static top-level import (not lazy) so resolving a module never re-enters our
// own resolve hook, which previously caused infinite recursion / stack overflow.
import { resolve as routeTestResolve } from "../nova/routeTestLoader.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@backend/services/otp.service") {
    return {
      url: pathToFileURL(path.join(projectRoot, "tests", "security", "fixtures", "mockOtpService.mjs")).href,
      shortCircuit: true,
    };
  }
  if (specifier === "@/lib/authSession") {
    return {
      url: pathToFileURL(
        path.join(projectRoot, "tests", "security", "fixtures", "mockAuthSession.mjs")
      ).href,
      shortCircuit: true,
    };
  }
  return routeTestResolve(specifier, context, nextResolve);
}
