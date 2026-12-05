/** Tipos de datos que devuelve la API (NestJS) */

export type MediaVariants = { sm: string; md: string; lg: string };

export interface Media {
  id: string;
  kind: 'IMAGE' | 'VIDEO';
  path: string;
  variants: MediaVariants | null;
  width: number | null;
  height: number | null;
  blurDataUrl: string | null;
  dominantColor: string | null;
  alt: string | null;
}

export interface MediaFull extends Media {
  mime: string | null;
  sizeBytes: number | null;
  source: string | null;
  sortOrder: number;
  createdAt: string;
}

export interface CategoryRef {
  id: string;
  slug: string;
  name: string;
  shortName?: string | null;
}

export interface Category extends CategoryRef {
  shortName: string | null;
  tagline: string | null;
  description: string | null;
  materials: string[];
  cover: Media | null;
  coverId: string | null;
  sortOrder: number;
  featured: boolean;
  active: boolean;
  productCount: number;
  workCount: number;
}

export type PriceTier = { minQty: number; price: number; label?: string };
export type SizeOption = { label: string; width?: number; height?: number };
export type QuoteMode = 'AREA' | 'UNITS' | 'CUSTOM';

export interface Product {
  id: string;
  slug: string;
  name: string;
  categoryId: string;
  category: CategoryRef;
  summary: string | null;
  description: string | null;
  priceFrom: number | null;
  priceTiers: PriceTier[];
  priceNote: string | null;
  unit: string;
  leadTime: string | null;
  materials: string[];
  finishes: string[];
  features: string[];
  sizes: SizeOption[];
  specs: Record<string, string>;
  quoteMode: QuoteMode;
  minQty: number;
  featured: boolean;
  active: boolean;
  sortOrder: number;
  views: number;
  cover: Media | null;
  images: Media[];
  updatedAt: string;
}

export interface WorkCard {
  id: string;
  slug: string;
  title: string;
  client: string | null;
  location: string | null;
  doneAt: string | null;
  summary: string | null;
  materials: string[];
  featured: boolean;
  active: boolean;
  sortOrder: number;
  views: number;
  categoryId: string;
  productId?: string | null;
  category: CategoryRef;
  cover: Media | null;
  preview: Media[];
  imageCount: number;
  instagramCode: string | null;
}

export interface WorkDetail extends Omit<WorkCard, 'preview' | 'imageCount'> {
  description: string | null;
  images: Media[];
  product: Pick<Product, 'id' | 'slug' | 'name' | 'summary' | 'priceFrom' | 'quoteMode'> | null;
  prev: { slug: string; title: string } | null;
  next: { slug: string; title: string } | null;
  related: WorkCard[];
  updatedAt: string;
}

export interface ProductDetail extends Product {
  relatedWorks: { id: string; slug: string; title: string; client: string | null; location: string | null; doneAt: string | null; cover: Media | null }[];
  siblings: Product[];
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

export interface WorkFacets {
  categories: { slug: string; name: string; shortName: string | null; n: number }[];
  locations: { location: string; n: number }[];
  years: { year: number; n: number }[];
}

export interface HighlightItem {
  id: string;
  mediaId: string;
  media: Media;
  caption: string | null;
  workId: string | null;
  productId: string | null;
  work: { id: string; slug: string; title: string } | null;
  product: { id: string; slug: string; name: string } | null;
  linkUrl: string | null;
  durationMs: number;
  sortOrder: number;
}

export interface Highlight {
  id: string;
  slug: string;
  title: string;
  coverId: string | null;
  cover: Media | null;
  categoryId: string | null;
  category: CategoryRef | null;
  sortOrder: number;
  active: boolean;
  items: HighlightItem[];
}

export interface Banner {
  id: string;
  placement: 'HOME_HERO' | 'HOME_STRIP' | 'SERVICES';
  title: string;
  subtitle: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  mediaId: string | null;
  media: Media | null;
  active: boolean;
  startsAt: string | null;
  endsAt: string | null;
  sortOrder: number;
}

export interface BusinessInfo {
  name: string;
  tagline: string;
  description: string;
  owner?: string;
  phone: string;
  whatsapp: string;
  whatsappGreeting?: string;
  email?: string;
  address: string;
  crossStreets?: string;
  city: string;
  province: string;
  postalCode?: string;
  country: string;
  lat?: number;
  lng?: number;
  mapsUrl?: string;
  instagram: string;
  instagramUrl: string;
  serviceArea: string[];
  shipping?: string;
  paymentMethods: string[];
  credentials?: string;
  motto?: string;
  stats?: { posts?: number; followers?: number; since?: number };
}

export type Season = 'REGULAR' | 'SUMMER';
export type Range = { opens: string; closes: string };

export interface HoursStatus {
  configured: boolean;
  season: Season;
  seasonConfig: { mode: 'AUTO' | Season; summerStart: string; summerEnd: string };
  weekday: number;
  isOpen: boolean;
  closesAt: string | null;
  closingSoon: boolean;
  next: { weekday: number; dayLabel: string; opens: string } | null;
  today: Range[];
  todaySpecial: { label: string; closed: boolean } | null;
  upcomingSpecialDays: { id: string; date: string; label: string; closed: boolean; opens: string | null; closes: string | null }[];
  weeks: Record<Season, { weekday: number; label: string; ranges: Range[] }[]>;
  hasSummer: boolean;
}

export interface PublicBusiness {
  info: BusinessInfo | null;
  hours: HoursStatus;
  counts: { works: number; products: number };
}

export interface SearchResults {
  q: string;
  store?: StoreCard[];
  products: (Pick<Product, 'id' | 'slug' | 'name' | 'summary' | 'priceFrom' | 'cover'> & { category: CategoryRef })[];
  works: { id: string; slug: string; title: string; client: string | null; location: string | null; doneAt: string | null; cover: Media | null; category: { slug: string; name: string } }[];
  categories: { id: string; slug: string; name: string; tagline: string | null; cover: Media | null }[];
}

// ---------------------------------------------------------------- panel
export type Role = 'ADMIN' | 'EDITOR';
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  active?: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export type QuoteStatus = 'NEW' | 'CONTACTED' | 'QUOTED' | 'APPROVED' | 'IN_PRODUCTION' | 'READY' | 'DELIVERED' | 'CANCELLED';
export type DeliveryMethod = 'PICKUP' | 'INSTALL' | 'SHIPPING';

export interface Quote {
  id: string;
  code: string;
  kind: 'QUOTE' | 'CONTACT' | 'ORDER';
  status: QuoteStatus;
  customerName: string;
  phone: string;
  email: string | null;
  city: string | null;
  productId: string | null;
  productName: string | null;
  categoryId: string | null;
  width: string | null;
  height: string | null;
  quantity: number;
  material: string | null;
  finish: string | null;
  size: string | null;
  needsDesign: boolean;
  delivery: DeliveryMethod;
  deadline: string | null;
  message: string | null;
  estimate: number | null;
  quotedPrice: number | null;
  adminNotes: string | null;
  source: string;
  contactedAt: string | null;
  createdAt: string;
  updatedAt: string;
  fileCount?: number;
}

export interface OrderItem {
  id: string;
  productId: string | null;
  name: string;
  sku: string | null;
  unitPrice: number | null;
  quantity: number;
  subtotal: number | null;
  product: { id: string; slug: string; active: boolean } | null;
}

export interface QuoteDetail extends Quote {
  items: OrderItem[];
  files: { id: string; originalName: string; mime: string | null; sizeBytes: number | null; createdAt: string }[];
  events: { id: string; type: string; fromStatus: QuoteStatus | null; toStatus: QuoteStatus | null; note: string | null; createdAt: string; user: { name: string } | null }[];
  product: { id: string; slug: string; name: string } | null;
  category: { id: string; name: string } | null;
  whatsappUrl: string;
  customerWhatsapp: string;
  /** Pedido del taller creado a partir de esta consulta */
  order: { id: string; number: number; status: WorkOrderStatus } | null;
}

export interface QuoteList extends Paginated<Quote> {
  byStatus: Partial<Record<QuoteStatus, number>>;
}

export interface ActivityItem {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  label: string | null;
  createdAt: string;
  userName: string | null;
}

export interface AdminStats {
  totals: { quotesNew: number; quotes7: number; quotes30: number; inProgress: number; works: number; products: number; categories: number; highlights: number; media: number };
  byStatus: Partial<Record<QuoteStatus, number>>;
  daily: { day: string; count: number }[];
  recentQuotes: Quote[];
  topWorks: { id: string; slug: string; title: string; views: number; cover: Media | null }[];
  topProducts: { id: string; slug: string; name: string; views: number }[];
  topRequested: { name: string; n: number }[];
  hours: { configured: boolean; isOpen: boolean; closesAt: string | null; next: HoursStatus['next'] };
  activity: ActivityItem[];
  orders: OrderSummary;
}

// ---------------------------------------------------------------- pedidos del taller
export type WorkOrderStatus = 'TO_CONFIRM' | 'PENDING' | 'IN_PROGRESS' | 'READY' | 'DELIVERED' | 'CANCELLED';
export type PaymentMethod = 'EFECTIVO' | 'TRANSFERENCIA' | 'MERCADO_PAGO' | 'TARJETA' | 'OTRO';
/** NO_PRICE: todavía sin total · UNPAID: sin seña · PARTIAL: señado · PAID: pago */
export type PaymentState = 'NO_PRICE' | 'UNPAID' | 'PARTIAL' | 'PAID';

export interface WorkOrder {
  id: string;
  number: number;
  /** "#0157" */
  ref: string;
  code: string;
  trackUrl: string;
  status: WorkOrderStatus;
  customerName: string;
  phone: string | null;
  title: string;
  details: string | null;
  delivery: DeliveryMethod;
  dueDate: string | null;
  dueNote: string | null;
  total: number | null;
  paid: number;
  balance: number;
  payment: PaymentState;
  notes: string | null;
  source: 'mostrador' | 'web' | 'whatsapp' | 'excel' | string;
  quoteId: string | null;
  orderedAt: string;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkOrderDetail extends WorkOrder {
  payments: { id: string; amount: number; method: PaymentMethod; note: string | null; paidAt: string; user: { name: string } | null }[];
  events: { id: string; type: string; fromStatus: WorkOrderStatus | null; toStatus: WorkOrderStatus | null; note: string | null; createdAt: string; user: { name: string } | null }[];
  author: { name: string } | null;
  quote: { id: string; code: string; kind: Quote['kind'] } | null;
  customerWhatsapp: string | null;
  /** Mensaje sugerido para mandarle al cliente */
  message: string;
  related: { id: string; number: number; ref: string; title: string; status: WorkOrderStatus; total: number | null; paid: number; balance: number; orderedAt: string }[];
}

export interface WorkOrderList extends Paginated<WorkOrder> {
  amount: number;
  balance: number;
}

export interface OrderBoard {
  items: WorkOrder[];
  today: string;
}

export interface OrderSummary {
  byStatus: Partial<Record<WorkOrderStatus, number>>;
  active: number;
  all: number;
  unpaid: { count: number; amount: number };
  overdue: number;
  dueToday: number;
  month: { key: string; orders: number; amount: number; collected: number };
  months: { month: string; count: number }[];
}

// ---------------------------------------------------------------- caja (la plata que entró, día por día)
/** SENA: primer pago y queda saldo · A_CUENTA: otro pago parcial · SALDO: el que termina de cancelar · TOTAL: un solo pago por todo */
export type CashConcept = 'SENA' | 'A_CUENTA' | 'SALDO' | 'TOTAL';
export type CashByMethod = Record<PaymentMethod, number>;

export interface CashPayment {
  id: string;
  amount: number;
  method: PaymentMethod;
  concept: CashConcept;
  note: string | null;
  paidAt: string;
  user: string | null;
  order: { id: string; ref: string; customerName: string; title: string; total: number | null; balance: number; status: WorkOrderStatus };
}

/** Plata que salió: un pago a un proveedor */
export interface CashOutflow {
  id: string;
  amount: number;
  method: PaymentMethod;
  note: string | null;
  createdAt: string;
  user: string | null;
  supplier: { id: string; name: string };
}

export interface CashDay {
  /** YYYY-MM-DD en la hora del taller */
  day: string;
  /** Lo que entró (señas y cobros) */
  amount: number;
  count: number;
  byMethod: CashByMethod;
  payments: CashPayment[];
  /** Lo que salió (pagos a proveedores) */
  out: number;
  outflows: CashOutflow[];
}

export interface CashReport {
  from: string;
  to: string;
  today: string;
  quick: { today: number; week: number; month: number; outToday: number; outWeek: number; outMonth: number; weekFrom: string; monthFrom: string };
  total: { amount: number; count: number; byMethod: CashByMethod };
  /** Pagos a proveedores en el rango */
  out: { amount: number; count: number; byMethod: CashByMethod };
  /** Días con movimientos, del más nuevo al más viejo */
  days: CashDay[];
  truncated: boolean;
}

export interface OrderCustomer {
  name: string;
  phone: string | null;
  orders: number;
  last: string;
}

/** Lo que ve el cliente en /seguimiento/<código> */
export interface OrderTracking {
  ref: string;
  code: string;
  firstName: string;
  title: string;
  details: string | null;
  status: WorkOrderStatus;
  delivery: DeliveryMethod;
  dueDate: string | null;
  dueNote: string | null;
  orderedAt: string | null;
  deliveredAt: string | null;
  total: number | null;
  paid: number;
  balance: number;
  reached: Partial<Record<WorkOrderStatus, string>>;
  updatedAt: string;
}

// ---------------------------------------------------------------- tienda
export interface StoreCategory {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  description: string | null;
  cover: Media | null;
  coverId: string | null;
  sortOrder: number;
  active: boolean;
  productCount: number;
}

export interface StoreCard {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  subcategory: string | null;
  price: number | null;
  unit: string;
  inStock: boolean;
  featured: boolean;
  image: Media | null;
  category: { id: string; slug: string; name: string };
}

export interface StoreProduct extends StoreCard {
  categoryId: string;
  sku: string | null;
  description: string | null;
  active: boolean;
  views: number;
  ordered: number;
  updatedAt: string;
}

export interface StoreProductDetail extends StoreProduct {
  related: StoreCard[];
}

export interface StoreAdminProduct extends StoreProduct {
  referencePrice: number | null;
  source: string;
  sourceId: string | null;
  syncedAt: string | null;
  imageId: string | null;
  sortOrder: number;
}

export interface StoreList<T = StoreCard> extends Paginated<T> {
  subcategories: { name: string; n: number }[];
  category: { id: string; slug: string; name: string; tagline: string | null; description: string | null } | null;
}

export type StoreSort = 'relevancia' | 'precio-asc' | 'precio-desc' | 'nombre' | 'nuevos';

export interface StoreImportStatus {
  running: boolean;
  phase: 'idle' | 'catalog' | 'products' | 'done' | 'error';
  startedAt: string | null;
  finishedAt: string | null;
  found: number;
  done: number;
  created: number;
  updated: number;
  failed: number;
  error: string | null;
}

export interface StoreSummary {
  total: number;
  noPrice: number;
  custom: number;
  noStock: number;
  hidden: number;
  import: { last: { ok?: boolean; at?: string; found?: number; created?: number; updated?: number; failed?: number; error?: string | null } | null; products: number; status: StoreImportStatus };
}

/** Sugerencia de pedido que salió de un chat de WhatsApp y espera que alguien la apruebe */
export interface OrderDraft {
  id: string;
  /** pegado: alguien pegó el mensaje · chat: llegó de la lectura de chats · audio: un audio pasado a texto */
  origin: 'pegado' | 'chat' | 'audio' | string;
  /** El cliente ya dio el OK en la charla */
  confirmed: boolean;
  customerName: string;
  phone: string | null;
  title: string;
  details: string | null;
  delivery: DeliveryMethod;
  dueDate: string | null;
  dueNote: string | null;
  total: number | null;
  deposit: number | null;
  /** El mensaje del que salió */
  excerpt: string | null;
  /** La leyó la IA (si no, hay que completarla a mano) */
  ai: boolean;
  /** Tiene lo mínimo para aprobarla de un toque */
  complete: boolean;
  createdAt: string;
}

export interface OrderDraftList {
  items: OrderDraft[];
  /** Hay una clave de IA cargada en el servidor */
  ai: boolean;
}

export interface WhatsappSettings {
  enabled: boolean;
  excludedNumbers: string[];
  staffNumbers: string[];
  retentionDays: number;
  confirmPhrase: string;
  digestTime: string;
  /** Lo que la IA lee con seguridad se aplica solo en los pedidos */
  autoApply: boolean;
}

/** Algo que la lectura de WhatsApp hizo sola en un pedido */
export interface WaAutoChange {
  id: string;
  kind: 'created' | 'status' | 'due_date' | 'total' | 'details' | 'note';
  from: string | null;
  to: string | null;
  /** Lo que dijo el chat */
  quote: string | null;
  createdAt: string;
  undoneAt: string | null;
  canUndo: boolean;
  order: { id: string; ref: string; customerName: string; title: string; status: WorkOrderStatus };
}

export interface WaAutoChangeList {
  items: WaAutoChange[];
}

export interface WhatsappStatus {
  provider: string;
  /** El número del taller ya está conectado */
  configured: boolean;
  settings: WhatsappSettings;
  conversations: number;
  lastMessageAt: string | null;
  messagesLast24h: number;
  pendingAnalysis: number;
  ai: boolean;
}

// ---------------------------------------------------------------- proveedores (lo que se les compra y se les paga)
/** PURCHASE: compra (suma a lo que se le debe) · PAYMENT: pago (lo baja) */
export type SupplierEntryKind = 'PURCHASE' | 'PAYMENT';

export interface SupplierSummary {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  archived: boolean;
  purchased: number;
  paid: number;
  /** Lo que se le debe (negativo: a favor del taller) */
  balance: number;
  monthPurchased: number;
  monthPaid: number;
  lastDay: string | null;
  entries: number;
}

export interface SupplierList {
  items: SupplierSummary[];
  totals: { owed: number; inFavor: number; monthPurchased: number; monthPaid: number; month: string };
}

export interface SupplierEntry {
  id: string;
  kind: SupplierEntryKind;
  day: string;
  amount: number;
  description: string | null;
  method: PaymentMethod | null;
  user: string | null;
  createdAt: string;
  /** Lo que se le debía después de este movimiento */
  balanceAfter: number;
}

export interface SupplierDetail extends SupplierSummary {
  /** Del más nuevo al más viejo */
  items: SupplierEntry[];
}
