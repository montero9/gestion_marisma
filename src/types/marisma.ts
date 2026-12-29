export type AnimalType = 'EQUINO' | 'BOVINO';

export type Sex = 'H' | 'M';

export type PresenceStatus = 'DENTRO' | 'FUERA' | 'PROGRAMADO_ENTRADA' | 'PLAZA_VACANTE';

export interface Rastra {
  id: string;
  propietarioRastra: string;
  rastrasChip: string; // Microchip / Identificación
  ueln: string;
  nombre: string;
  sexo: Sex;
  fechaNacimiento: string; // DD/MM/AA
  capa: string;
  fechaEntrada?: string;
  fechaSalida?: string;
  observaciones?: string;
}

export interface AnimalDocument {
  id: string;
  nombre: string;
  tipo: 'PASAPORTE_DIE' | 'TARJETA_MOVIMIENTO' | 'GUIA_SANITARIA' | 'CERTIFICADO_SANEAMIENTO' | 'FOTO_HIERRO' | 'OTRO';
  fechaSubida: string;
  tamano: string;
  url?: string;
  fileData?: string; // Base64 data for uploaded files
}

export type AnnotationCategory = 'REVISION' | 'VETERINARIA' | 'GUARDERIA' | 'DOCUMENTAL' | 'INCIDENCIA' | 'OTROS';

export interface Annotation {
  id: string;
  fecha: string;
  autor: string;
  categoria: AnnotationCategory;
  texto: string;
}

export interface Association {
  id: string;
  nombre: string;
  cif: string;
  creadoEn?: string;
}

export interface Movement {
  id: string;
  animalId: string;
  campana?: string; // Campaña municipal en la que se registra el movimiento (e.g. "2025-2026", "250")
  identificacion1?: string; // Microchip o Crotal para trazabilidad completa entre campañas
  tipoAnimal: AnimalType;
  plazaNumero: string;
  nombreAnimal: string;
  propietario: string;
  tipoMovimiento: 'ENTRADA' | 'SALIDA';
  fecha: string; // YYYY-MM-DD or DD/MM/YYYY
  motivo: 'ADJUDICACION' | 'SANEAMIENTO' | 'VENTA' | 'PARIDERA' | 'RETIRADA_TEMPORAL' | 'TRASLADO_CUADRA' | 'FALLECIMIENTO' | 'OTRO';
  numeroGuia?: string;
  guardaResponsable: string;
  observaciones?: string;
  liberarPlaza?: boolean;
}

export interface Animal {
  id: string;
  tipo: AnimalType; // 'EQUINO' or 'BOVINO'
  campana: string; // e.g. "2025-2026", "2026-2027"
  plazaNumero: string; // e.g. "HI001"
  propietario: string;
  finca: string; // Default: "HINOJOS"
  identificacion1: string; // Microchip / Crotal (e.g. "724019010080788")
  identificacion2: string; // UELN / Pasaporte (e.g. "724901000121842")
  nombreAnimal: string;
  sexo: Sex;
  fechaNacimiento: string; // DD/MM/YY
  capa: string; // Castaña, Torda, Alazana, Bayo, etc.
  fechaUltimaRevision?: string; // Date or text like "ENTRA 26/04/26" or "02/05/2026"
  estadoPresencia: PresenceStatus;
  fechaEntradaMarisma?: string;
  fechaSalidaMarisma?: string;
  esSemental?: boolean;
  esPlazaVacante?: boolean;
  animalAnteriorId?: string;
  rastra?: Rastra | null;
  documentos: AnimalDocument[];
  anotaciones: Annotation[];
  saneamiento1?: boolean;
  saneamiento2?: boolean;
  creadoEn: string;
  actualizadoEn: string;
}

export interface CampaignSaneamientoDates {
  saneamiento1Fecha: string | null;
  saneamiento2Fecha: string | null;
}

export type CampaignSaneamientosMap = Record<string, CampaignSaneamientoDates>;

export interface Owner {
  id: string;
  campana?: string; // e.g. "2025-2026", "2026-2027"
  nombreCompleto: string;
  dniCif: string;
  telefono: string;
  email: string;
  direccion: string;
  municipio: string;
  codigoRega?: string; // Código de Explotación Ganadera
  asociacion?: string; // e.g. "Asociación Nacional de Criadores de Ganado Marismeño"
  notas?: string;
}

export interface Stallion {
  id: string;
  tipo: AnimalType;
  campana: string;
  plazaNumero?: string; // Código identificativo interno (e.g. "SEM01", "SEMB01") - No cuenta como plaza en estadísticas
  nombre: string;
  identificacionChip: string;
  ueln: string;
  propietario: string;
  fechaNacimiento: string;
  capa: string;
  estadoAprobacion: 'AUTORIZADO' | 'PENDIENTE_VALORACION' | 'NO_AUTORIZADO';
  estadoPresencia?: 'DENTRO' | 'FUERA';
  fechaEntradaMarisma?: string;
  fechaSalidaMarisma?: string;
  numeroYeguasCubiertas?: number;
  zonaMarisma?: string;
  observaciones?: string;
  documentos?: AnimalDocument[];
  anotaciones?: Annotation[];
  saneamiento1?: boolean;
  saneamiento2?: boolean;
}

export type UserRole = 'ADMINISTRADOR' | 'CONSULTA';

export interface User {
  id: string;
  username: string;
  nombreCompleto: string;
  rol: UserRole;
  cargo: string;
  email: string;
  avatarInitials: string;
  activo: boolean;
  campanaActiva?: string;
}

export type AuditAction =
  | 'ALTA'
  | 'MODIFICACION'
  | 'BAJA'
  | 'PERMUTA'
  | 'MOVIMIENTO'
  | 'NUEVA_CAMPANA'
  | 'RENOMBRAR_CAMPANA'
  | 'ELIMINAR_CAMPANA'
  | 'CREAR_EDITAR_GANADERO'
  | 'ELIMINAR_GANADERO'
  | 'INICIO_SESION'
  | 'CIERRE_SESION'
  | 'CREAR_EDITAR_USUARIO'
  | 'ELIMINAR_USUARIO'
  | 'DESCARGA_COPIA_SEGURIDAD'
  | 'RESTAURAR_COPIA_SEGURIDAD'
  | 'CREAR_ENTRADA'
  | 'MODIFICAR_ENTRADA'
  | 'ELIMINAR_ENTRADA'
  | 'ENVIO_PERMISOS_DONANA'
  | 'DESCARGA_ODS_ENTRADA'
  | 'IMPORTAR_PIGGAN'
  | 'CONFIGURAR_IA_PIGGAN'
  | 'OTRO';

export type AuditEntity =
  | 'ANIMAL'
  | 'MOVIMIENTO'
  | 'PLAZAS'
  | 'CAMPANA'
  | 'GANADERO'
  | 'ASOCIACION'
  | 'SEMENTAL'
  | 'USUARIO'
  | 'ENTRADA'
  | 'PIGGAN'
  | 'SISTEMA';

export interface AuditLog {
  id: string;
  fecha: string;
  usuarioId?: string;
  usuarioNombre: string;
  usuarioRol: UserRole;
  accion: AuditAction | string;
  entidad: AuditEntity | string;
  entidadId?: string;
  detallesJson?: string;
  ip?: string;
}

// ==============================================================================
// MÓDULO ENTRADAS (COMUNICACIÓN PERMISOS MARISMA DE HINOJOS - DOÑANA)
// ==============================================================================

export type TipoRemesa = 'ORDINARIA' | 'EXTRAORDINARIA';
export type EstadoRemesa = 'BORRADOR' | 'GENERADO' | 'ENVIANDO' | 'ENVIADO';

export interface EntradaAnimal {
  id: string;
  remesaId: string;
  personaEntradaId: string;
  animalId?: string | null;
  esManual: boolean;
  plazaNumero: string;
  identificacionChip: string;
  nombreAnimal?: string;
  propietarioNombre?: string;
  faena: 'SOLTAR' | 'RECOGER';
  guiaDocumentoId?: string;
  guiaArchivoUrl?: string;
  guiaArchivoNombre?: string;
  creadoEn?: string;
}

export interface EntradaPersona {
  id: string;
  remesaId: string;
  diaSemana: string; // 'SABADO' | 'DOMINGO' | 'MIERCOLES' | 'JUEVES' | custom
  fecha: string; // YYYY-MM-DD
  esTitular: boolean;
  titularId?: string | null;
  dni?: string;
  nombreApellidos: string;
  ownerId?: string | null;
  faena: string; // 'REPASAR' | 'SOLTAR' | 'RECOGER' | 'RECOGER_SOLTAR' | custom
  finca: string; // 'MARISMA DE HINOJOS'
  matriculas?: string;
  telefono?: string;
  observacionesRaw?: string;
  ordenFila: number;
  animales?: EntradaAnimal[];
}

export interface EntradaRemesa {
  id: string;
  campana: string;
  tipoRemesa: TipoRemesa;
  tituloOficial: string;
  fechas: string[]; // ['2026-10-24', '2026-10-25']
  diasTexto: string; // 'Sábado 24 y Domingo 25 de Octubre'
  estado: EstadoRemesa;
  archivoOdsNombre?: string;
  archivoOdsUrl?: string;
  fechaEnvioEmail?: string;
  destinatariosEmail?: string;
  observacionesGenerales?: string;
  creadoPorUsuarioId?: string;
  creadoPorNombre?: string;
  creadoEn: string;
  actualizadoEn: string;
  personas?: EntradaPersona[];
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  destinatarios: string;
  bcc: string;
}

// ==============================================================================
// MÓDULO PIGGAN (AISLADO - EXTRACCIÓN IA Y COMPARATIVA DE CENSO OFICIAL)
// ==============================================================================

export type PigganAiProvider = 'gemini' | 'openai' | 'anthropic' | 'openai_compatible';

export interface PigganAiConfig {
  provider: PigganAiProvider;
  model: string;
  baseUrl?: string;
  apiKey: string;
  hasApiKey?: boolean;
}

export interface PigganDiffFieldChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

export type PigganDiffCategory = 'ALTA' | 'BAJA' | 'CAMBIO_TITULAR' | 'OTRO_CAMBIO';

export interface PigganDiffItem {
  category: PigganDiffCategory;
  identificadorPrincipal: string;
  identificadorSecundario?: string;
  nombre?: string;
  sexo?: 'H' | 'M' | '';
  fechaNacimiento?: string;
  propietarioNombre?: string;
  propietarioDniCif?: string;
  estadoActual?: string;
  changes: PigganDiffFieldChange[];
}

export interface PigganDiffSummary {
  especie: AnimalType;
  fechaComparacion: string;
  archivoAnterior?: string;
  fechaDocumentoAnterior?: string;
  archivoNuevo?: string;
  fechaDocumentoNuevo?: string;
  esPrimeraCarga: boolean;
  totalAnterior: number;
  totalNuevo: number;
  counts: {
    altas: number;
    bajas: number;
    cambiosTitular: number;
    otrosCambios: number;
    sinCambios: number;
  };
  truncated?: boolean;
  items: PigganDiffItem[];
}

export interface PigganImportMeta {
  especie: AnimalType;
  archivoNombre: string;
  fechaImportacion: string;
  fechaDocumento?: string;
  explotacionCodigo?: string;
  totalRegistros: number;
  totalPaginas: number;
  proveedorIa?: string;
  modeloIa?: string;
  usuarioNombre?: string;
  resumen?: {
    advertencias?: string[];
    paginasProcesadas?: number;
    lotesUsados?: number;
    ultimoCambio?: PigganDiffSummary;
  };
  actualizadoEn: string;
}

export interface PigganAnimalRecord {
  id: string;
  especie: AnimalType;
  numeroFila: number;
  paginaPdf: number;
  identificadorPrincipal: string; // Microchip (EQUINO) o Crotal ES... (BOVINO)
  identificadorSecundario: string; // T.S.Equina / UELN (EQUINO) u otro código
  nombre: string;
  especieTexto?: string;
  morfotipo?: string;
  sexo?: 'H' | 'M' | '';
  fechaNacimiento?: string;
  capa?: string;
  estadoActual?: string; // LOCALIZADO / SUPUESTAMENTE LOCALIZADO
  origen?: string;
  explotacionNacimiento?: string;
  fechaEntradaExplotacion?: string;
  fechaIdentificacion?: string;
  madre?: string;
  propietarioDniCif: string;
  propietarioNombre: string;
  vacunadoLenguaAzul?: boolean;
  fechaVacunacionLenguaAzul?: string;
  bajaAnimal?: string;
  paisesEngorde?: string;
  fechaExpedicionDib?: string;
  alertas?: string[];
  extra?: Record<string, any>;
}
