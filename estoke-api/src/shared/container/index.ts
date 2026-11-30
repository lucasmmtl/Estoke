import { container } from "tsyringe";
import { EstoqueRepository } from "../../modules/estoque/infra/postgre/EstoqueRepository.js";
import { NotaFiscalRepository } from "../../modules/notaFiscal/infra/postgre/NotaFiscalRepository.js";
import { UsuarioRepository } from "../../modules/usuario/infra/postgre/UsuarioRepository.js";
import { DanfeLeitor } from "../../modules/notaFiscal/infra/pdf/DanfeLeitor.js";
import { R2ArmazenamentoNotas } from "../../modules/notaFiscal/infra/storage/R2ArmazenamentoNotas.js";

container.registerSingleton("EstoqueRepository", EstoqueRepository);
container.registerSingleton("NotaFiscalRepository", NotaFiscalRepository);
container.registerSingleton("UsuarioRepository", UsuarioRepository);
container.registerSingleton("LeitorNotaFiscal", DanfeLeitor);
container.registerSingleton("ArmazenamentoNotas", R2ArmazenamentoNotas);
