export interface TestModelOptions {
  readonly baseURL: string;
  readonly model: string;
  readonly effort: 'low' | 'medium';
  readonly contextWindow: number;
  readonly plan?: boolean;
}
