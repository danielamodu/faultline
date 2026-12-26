// Normalizes tool-call arguments coming from AI models.
//
// TensorPass's free model sometimes prefixes string arguments with an internal
// placeholder token plus a newline, e.g. "<value#ae34f533>\ncheckout-service".
// TensorPass's gateway validates the tool arguments against the JSON schema
// before forwarding the call to this MCP server, so the published schemas use
// plain strings (no enum/integer keywords the gateway would reject) and this
// module strips the placeholder prefix and coerces numeric fields back to
// integers before approval-token checks and tool execution.

const VALUE_PLACEHOLDER_PREFIX = /^(?:\s*<value#[0-9a-fA-F]+>\s*)+/;
const INTEGER_FIELDS = new Set(['pid', 'maxConnections', 'limit']);

export function stripValuePlaceholder(value: string): string {
  return value.replace(VALUE_PLACEHOLDER_PREFIX, '').trim();
}

function normalizeValue(value: unknown, key?: string): unknown {
  if (typeof value === 'string') {
    const cleaned = stripValuePlaceholder(value);
    if (key && INTEGER_FIELDS.has(key) && /^-?\d+$/.test(cleaned)) {
      const parsed = Number(cleaned);
      if (Number.isSafeInteger(parsed)) {
        return parsed;
      }
    }
    return cleaned;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeValue(item));
  }
  if (typeof value === 'object' && value !== null) {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      result[key] = normalizeValue(entry, key);
    }
    return result;
  }
  return value;
}

export function normalizeToolArguments(
  args: Record<string, unknown>,
): Record<string, unknown> {
  return normalizeValue(args) as Record<string, unknown>;
}
