export interface WriteTextInput {
  path: string;
  text: string;
  overwrite?: boolean;
}

export interface JsonQueryInput {
  path?: string;
  filePath?: string;
  json?: string;
}

export interface SqliteQueryInput {
  database: string;
  sql: string;
  params?: Array<string | number | null>;
  mode?: "run" | "get" | "all";
}
