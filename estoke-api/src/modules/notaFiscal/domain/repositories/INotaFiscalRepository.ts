import type {
  CreateNotaFiscalParams,
  GetNotaFiscalDTO,
  PutNotaFiscalDTO,
  SoftDeleteNotaFiscalDTO,
} from "../../applications/schemas/NotaFiscalSchemas.js";
import type { ArquivoGuardado } from "../services/IArmazenamentoNotas.js";

export interface INotaFiscalRepository {
  CreateNotaFiscal(params: CreateNotaFiscalParams): Promise<void>;
  GetNotaFiscal(params: GetNotaFiscalDTO): Promise<any>;
  /** Null quando a nota não existe, foi excluída ou não tem PDF guardado. */
  GetArquivoNotaFiscal(idNotaFiscal: number): Promise<ArquivoGuardado | null>;
  GetNotaFiscalLog(idNotaFiscal: number): Promise<any>;
  EditNotaFiscal(params: PutNotaFiscalDTO): Promise<boolean>;
  SoftDeleteNotaFiscal(params: SoftDeleteNotaFiscalDTO): Promise<boolean>;
}
