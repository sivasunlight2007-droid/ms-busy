declare module 'cors' {
  import type { RequestHandler } from 'express';

  interface CorsOptions {
    origin?:
      | boolean
      | string
      | RegExp
      | Array<string | RegExp>
      | ((
          requestOrigin: string | undefined,
          callback: (err: Error | null, origin?: boolean | string) => void
        ) => void);
    credentials?: boolean;
    methods?: string | string[];
    allowedHeaders?: string | string[];
  }

  function cors(options?: CorsOptions): RequestHandler;
  export = cors;
}
