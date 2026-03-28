// ============================================================
// HTTPResponse — GAS-compatible UrlFetchApp response object
// ============================================================

export class HTTPResponse {
  private readonly statusCode: number;
  private readonly headers: Record<string, string>;
  private readonly body: string;

  constructor(data: { status: number; headers: Record<string, string>; body: string }) {
    this.statusCode = data.status;
    this.headers = Object.freeze({ ...data.headers });
    this.body = data.body;
    Object.freeze(this);
  }

  getContentText(): string {
    return this.body;
  }

  getResponseCode(): number {
    return this.statusCode;
  }

  getHeaders(): Record<string, string> {
    return { ...this.headers };
  }
}
