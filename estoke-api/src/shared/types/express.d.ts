/** Arquivo recebido por upload (multer, armazenamento em memória). */
type ArquivoRecebido = {
  fieldname: string;
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
};

declare global {
  namespace Express {
    interface Request {
      usuario?: { id: number };
      file?: ArquivoRecebido;
    }
  }
}

export {};
