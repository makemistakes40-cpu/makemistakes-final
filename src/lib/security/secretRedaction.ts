const KV_SECRET_PATTERN =
  /((?<![a-z0-9])(?:[A-Z0-9_]*_)?(?:api[_-]?key|apiKey|secret|password|passwd|token|access[_-]?token|accessToken|client[_-]?secret|clientSecret)\s*[:=]\s*)(?:(["'])([^"'\r\n]*)\2|([^\s"',;)}>\]]+))/gi;

const NON_SECRET_QUOTED_VALUES = /^(?:|string|number|boolean|text|password|email|hidden|null|undefined)$/i;

const NON_SECRET_UNQUOTED_VALUES =
  /^(?:string|number|boolean|unknown|any|void|never|object|null|undefined|true|false|await|async|new|this|function|class|typeof|keyof|readonly|public|private|protected|interface|type|export|import|return)$/i;

const CODE_EXPRESSION_PREFIX =
  /^(?:process\.env|import\.|require\(|this\.|props\.|state\.|data\.|dto\.|user\.|req\.|res\.|ctx\.|form\.|input\.|e\.|event\.|err\.|error\.|result\.|value\.|val\.|JSON\.|Math\.|Object\.|Array\.)/;

function looksLikeCodeExpression(raw: string): boolean {
  if (raw.length < 6) return true;
  if (NON_SECRET_UNQUOTED_VALUES.test(raw)) return true;
  if (CODE_EXPRESSION_PREFIX.test(raw)) return true;
  if (/[(\[{<>?]|=>/.test(raw)) return true;
  // Property chains like `obj.field` are code unless they look like a long JWT (`eyJ...`).
  if (raw.includes(".") && !/^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/.test(raw)) return true;
  return false;
}

export function redactSecrets(
  value: string,
  options?: { bearerReplacement?: string }
): string {
  const bearerReplacement = options?.bearerReplacement ?? "Bearer [REDACTED]";

  return value
    .replace(/mongodb(?:\+srv)?:\/\/[^\s/@:]+(?::[^\s/@]*)?@[^\s/]+(?:\/[^\s]*)?/gi, "[REDACTED DATABASE URI]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED AWS KEY]")
    .replace(/\bAIza[0-9A-Za-z_-]{30,}\b/g, "[REDACTED API KEY]")
    .replace(/\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g, "[REDACTED PAYMENT KEY]")
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED TOKEN]")
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED PRIVATE KEY]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, bearerReplacement)
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{20,})\b/g, "[REDACTED CREDENTIAL]")
    .replace(
      KV_SECRET_PATTERN,
      (full, prefix: string, quote: string | undefined, quotedVal: string | undefined, unquotedVal: string | undefined) => {
        if (quote !== undefined && quotedVal !== undefined) {
          if (NON_SECRET_QUOTED_VALUES.test(quotedVal.trim())) {
            return full;
          }
          return `${prefix}${quote}[REDACTED]${quote}`;
        }
        if (unquotedVal !== undefined) {
          if (looksLikeCodeExpression(unquotedVal)) {
            return full;
          }
          return `${prefix}[REDACTED]`;
        }
        return full;
      }
    );
}
