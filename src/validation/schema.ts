import type { SchemaField } from "../models/operation.js";
import { AshError } from "../util/errors.js";

function describeLocation(path: string): string {
  return path.length === 0 ? "input" : `input.${path}`;
}

function validatePrimitive(expected: SchemaField["type"], value: unknown): boolean {
  if (expected === "null") {
    return value === null;
  }

  if (expected === "array") {
    return Array.isArray(value);
  }

  return typeof value === expected;
}

export function validateSchemaValue(schema: SchemaField, value: unknown, path = ""): void {
  if (!validatePrimitive(schema.type, value)) {
    throw new AshError(
      `Invalid type at ${describeLocation(path)}. Expected ${schema.type}.`,
      "ERR_SCHEMA_TYPE",
      {
        path,
        expected: schema.type,
        actual: value === null ? "null" : Array.isArray(value) ? "array" : typeof value,
      },
    );
  }

  if (schema.enum && typeof value === "string" && !schema.enum.includes(value)) {
    throw new AshError(
      `Invalid value at ${describeLocation(path)}. Expected one of ${schema.enum.join(", ")}.`,
      "ERR_SCHEMA_ENUM",
      {
        path,
        allowed: schema.enum,
        actual: value,
      },
    );
  }

  if (schema.type === "object" && schema.properties) {
    const record = value as Record<string, unknown>;

    for (const [key, property] of Object.entries(schema.properties)) {
      if (property.required && !(key in record)) {
        throw new AshError(
          `Missing required field at ${describeLocation(path ? `${path}.${key}` : key)}.`,
          "ERR_SCHEMA_REQUIRED",
          {
            path: path ? `${path}.${key}` : key,
          },
        );
      }

      if (key in record) {
        validateSchemaValue(property, record[key], path ? `${path}.${key}` : key);
      }
    }
  }

  if (schema.type === "array" && schema.items) {
    (value as unknown[]).forEach((item, index) => {
      validateSchemaValue(schema.items!, item, `${path}[${index}]`);
    });
  }
}
