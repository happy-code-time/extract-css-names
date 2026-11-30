export interface MatchEntry {
  find: string;
  replace: string;
  type?: "class" | "id";
}

export interface ExtractResult {
  css: MatchEntry[];
  js: MatchEntry[];
  declarations: Record<string, string>;
}

export class ClassNameHasher {
  constructor(options?: Record<string, unknown>);
  hashName(name: string, sourceFilePath?: string, seqIndex?: number): string;
}

export class ExtractCssNames {
  constructor(options?: Record<string, unknown>);
  extract(): Promise<ExtractResult>;
}

export default ExtractCssNames;
