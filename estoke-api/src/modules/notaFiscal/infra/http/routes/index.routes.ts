import { Router } from "express";
import multer from "multer";
import { NotaFiscalController } from "../controller/NotaFiscalController.js";
import { autenticacao } from "../../../../../shared/middlewares/autenticacao.js";
import { TAMANHO_MAXIMO_PDF } from "../../../applications/schemas/AnaliseNotaFiscalSchemas.js";

const notaFiscalRoutes: Router = Router();
const baseRoute = "notas-fiscais";

const notaFiscalController = new NotaFiscalController();

// o PDF fica em memória: é lido, analisado e descartado, nada vai para disco
const uploadNota = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANHO_MAXIMO_PDF, files: 1 },
});

notaFiscalRoutes.use(`/${baseRoute}`, autenticacao);

notaFiscalRoutes.post(
  `/${baseRoute}/analisar`,
  uploadNota.single("arquivo"),
  notaFiscalController.notaFiscalAnalise,
);

notaFiscalRoutes.get(`/${baseRoute}/`, notaFiscalController.notaFiscalListagem);
notaFiscalRoutes.get(
  `/${baseRoute}/:idNotaFiscal/log`,
  notaFiscalController.notaFiscalHistorico,
);
notaFiscalRoutes.get(
  `/${baseRoute}/:idNotaFiscal/arquivo`,
  notaFiscalController.notaFiscalArquivo,
);
notaFiscalRoutes.post(`/${baseRoute}/`, notaFiscalController.notaFiscalCadastro);
notaFiscalRoutes.put(
  `/${baseRoute}/:idNotaFiscal`,
  notaFiscalController.notaFiscalEdicao,
);
notaFiscalRoutes.delete(
  `/${baseRoute}/:idNotaFiscal`,
  notaFiscalController.notaFiscalExclusao,
);

export default notaFiscalRoutes;
