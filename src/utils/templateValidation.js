// Match complete placeholders at the body boundaries only.
const VARIABLE_AT_START = /^\{\{\s*(?:\d+|[a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/;
const VARIABLE_AT_END = /\{\{\s*(?:\d+|[a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}$/;

export function validateTemplateBody(value) {
  const body = String(value ?? '').trim();
  if (!body) return 'Message body is required.';
  if (VARIABLE_AT_START.test(body) || VARIABLE_AT_END.test(body)) {
    return "Variables can't be at the start or end of the template. Add message text before and after the variables.";
  }
  return '';
}
