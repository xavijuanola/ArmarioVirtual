// Fixed label sets shared by manual tagging and (later) the processor's zero-shot labels.
// Keys are English; UI labels are Spanish.

export const CATEGORIES = {
  top: 'Parte de arriba',
  bottom: 'Parte de abajo',
  outerwear: 'Abrigo / chaqueta',
  knitwear: 'Punto / sudadera',
  shoes: 'Calzado',
  socks: 'Calcetines',
  accessory: 'Accesorio',
} as const
export type Category = keyof typeof CATEGORIES

export const SUBCATEGORIES: Record<Category, Record<string, string>> = {
  top: {
    't-shirt': 'Camiseta',
    'graphic tee': 'Camiseta gráfica',
    shirt: 'Camisa',
    polo: 'Polo',
    'tank top': 'Camiseta de tirantes',
    'sports top': 'Camiseta deportiva',
  },
  bottom: {
    jeans: 'Vaqueros',
    chinos: 'Chinos',
    'dress pants': 'Pantalón de vestir',
    shorts: 'Pantalón corto',
    sweatpants: 'Pantalón de chándal',
    'athletic shorts': 'Pantalón corto deportivo',
    skirt: 'Falda',
  },
  outerwear: {
    blazer: 'Americana',
    coat: 'Abrigo',
    parka: 'Parka',
    'denim jacket': 'Cazadora vaquera',
    'bomber jacket': 'Bomber',
    'leather jacket': 'Chaqueta de cuero',
    windbreaker: 'Cortavientos',
  },
  knitwear: {
    sweater: 'Jersey',
    cardigan: 'Cárdigan',
    hoodie: 'Sudadera con capucha',
    sweatshirt: 'Sudadera',
    'quarter zip': 'Jersey media cremallera',
  },
  shoes: {
    sneakers: 'Zapatillas',
    'running shoes': 'Zapatillas de correr',
    'dress shoes': 'Zapatos de vestir',
    loafers: 'Mocasines',
    boots: 'Botas',
    sandals: 'Sandalias',
  },
  socks: {
    'dress socks': 'Calcetines de vestir',
    'casual socks': 'Calcetines casual',
    'sport socks': 'Calcetines deportivos',
  },
  accessory: {
    belt: 'Cinturón',
    cap: 'Gorra',
    scarf: 'Bufanda',
    watch: 'Reloj',
    bag: 'Bolso / mochila',
    tie: 'Corbata',
  },
}

export const PATTERNS = {
  solid: 'Liso',
  striped: 'Rayas',
  checked: 'Cuadros',
  print: 'Estampado',
  graphic: 'Gráfico',
} as const
export type Pattern = keyof typeof PATTERNS

export const SEASONS = {
  spring: 'Primavera',
  summer: 'Verano',
  autumn: 'Otoño',
  winter: 'Invierno',
} as const
export type Season = keyof typeof SEASONS

export interface PaletteColor {
  name: string
  label: string
  hex: string
  neutral: boolean
}

// ~30 named colors. Neutrals pair with anything; the rest count as accents.
export const PALETTE: PaletteColor[] = [
  { name: 'black', label: 'Negro', hex: '#111111', neutral: true },
  { name: 'charcoal', label: 'Gris marengo', hex: '#36454f', neutral: true },
  { name: 'grey', label: 'Gris', hex: '#8a8a8a', neutral: true },
  { name: 'light grey', label: 'Gris claro', hex: '#cfcfcf', neutral: true },
  { name: 'white', label: 'Blanco', hex: '#f8f8f5', neutral: true },
  { name: 'off-white', label: 'Crudo', hex: '#ece6d6', neutral: true },
  { name: 'beige', label: 'Beige', hex: '#d6c4a1', neutral: true },
  { name: 'camel', label: 'Camel', hex: '#b5874f', neutral: true },
  { name: 'khaki', label: 'Caqui', hex: '#a89a6a', neutral: true },
  { name: 'brown', label: 'Marrón', hex: '#6b4423', neutral: true },
  { name: 'dark brown', label: 'Marrón oscuro', hex: '#3d2817', neutral: true },
  { name: 'navy', label: 'Azul marino', hex: '#1f2a44', neutral: true },
  { name: 'denim', label: 'Vaquero', hex: '#3e5f8a', neutral: true },
  { name: 'olive', label: 'Verde oliva', hex: '#5b5f2f', neutral: true },
  { name: 'light blue', label: 'Azul claro', hex: '#a9c8e8', neutral: false },
  { name: 'blue', label: 'Azul', hex: '#2f5fd0', neutral: false },
  { name: 'teal', label: 'Verde azulado', hex: '#1f7a7a', neutral: false },
  { name: 'green', label: 'Verde', hex: '#2e8b3e', neutral: false },
  { name: 'forest green', label: 'Verde bosque', hex: '#1f4d2b', neutral: false },
  { name: 'mint', label: 'Verde menta', hex: '#a8e0c0', neutral: false },
  { name: 'yellow', label: 'Amarillo', hex: '#f2c94c', neutral: false },
  { name: 'mustard', label: 'Mostaza', hex: '#c9a227', neutral: false },
  { name: 'orange', label: 'Naranja', hex: '#e8741c', neutral: false },
  { name: 'rust', label: 'Teja', hex: '#a64b2a', neutral: false },
  { name: 'red', label: 'Rojo', hex: '#c62828', neutral: false },
  { name: 'burgundy', label: 'Burdeos', hex: '#6d1a2b', neutral: false },
  { name: 'pink', label: 'Rosa', hex: '#f0a6bc', neutral: false },
  { name: 'magenta', label: 'Magenta', hex: '#c2185b', neutral: false },
  { name: 'purple', label: 'Morado', hex: '#6a3d9a', neutral: false },
  { name: 'lavender', label: 'Lavanda', hex: '#c3b1e1', neutral: false },
]

export const PALETTE_BY_NAME: Record<string, PaletteColor> = Object.fromEntries(
  PALETTE.map((c) => [c.name, c]),
)

export const subcategoryLabel = (category: Category, sub: string) =>
  SUBCATEGORIES[category]?.[sub] ?? sub
