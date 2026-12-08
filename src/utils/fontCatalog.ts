export type AppFontCategory =
  | "Modern & Geometris"
  | "Editorial & Serif"
  | "Futuristik & Tech"
  | "Tegas & Poster"
  | "Kreatif & Retro"
  | "Skrip & Monospace";

export interface AppFontMeta {
  id: string;
  name: string;
  category: AppFontCategory;
  styleTag: string;
  description: string;
  cssFamily: string;
  googleSpec: string;
  samplePhrase: string;
}

export const DEFAULT_FONT_ID = "plus-jakarta-sans";

export const APP_FONT_CATEGORIES: AppFontCategory[] = [
  "Modern & Geometris",
  "Editorial & Serif",
  "Futuristik & Tech",
  "Tegas & Poster",
  "Kreatif & Retro",
  "Skrip & Monospace",
];

export const APP_FONT_CATALOG: AppFontMeta[] = [
  // 1. Modern & Geometris (9)
  {
    id: "plus-jakarta-sans",
    name: "Plus Jakarta Sans",
    category: "Modern & Geometris",
    styleTag: "Standar Pro",
    description: "Bersih, presisi tinggi, dan sangat nyaman untuk tabel angka & faktur harian.",
    cssFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    googleSpec: "Plus+Jakarta+Sans:wght@400;500;600;700;800",
    samplePhrase: "Faktur Bisnis Presisi 2026",
  },
  {
    id: "outfit",
    name: "Outfit",
    category: "Modern & Geometris",
    styleTag: "Geometris Modern",
    description: "Sudut geometris tajam dengan proporsi seimbang untuk tampilan dashboard kontemporer.",
    cssFamily: '"Outfit", sans-serif',
    googleSpec: "Outfit:wght@400;500;600;700",
    samplePhrase: "Faktur Bisnis Presisi 2026",
  },
  {
    id: "manrope",
    name: "Manrope",
    category: "Modern & Geometris",
    styleTag: "Korporat Halus",
    description: "Karakter korporat modern dengan keterbacaan prima di layar desktop maupun ponsel.",
    cssFamily: '"Manrope", sans-serif',
    googleSpec: "Manrope:wght@400;500;600;700",
    samplePhrase: "Faktur Bisnis Presisi 2026",
  },
  {
    id: "dm-sans",
    name: "DM Sans",
    category: "Modern & Geometris",
    styleTag: "Minimalis Rapi",
    description: "Tipografi ringkas berjarak lega yang membuat laporan keuangan terasa lapang.",
    cssFamily: '"DM Sans", sans-serif',
    googleSpec: "DM+Sans:wght@400;500;700",
    samplePhrase: "Faktur Bisnis Presisi 2026",
  },
  {
    id: "urbanist",
    name: "Urbanist",
    category: "Modern & Geometris",
    styleTag: "Kontemporer",
    description: "Desain urban bersih dengan kurva lembut untuk bisnis kreatif & modern.",
    cssFamily: '"Urbanist", sans-serif',
    googleSpec: "Urbanist:wght@400;500;600;700",
    samplePhrase: "Faktur Bisnis Presisi 2026",
  },
  {
    id: "sora",
    name: "Sora",
    category: "Modern & Geometris",
    styleTag: "Neo-Tech",
    description: "Bernuansa teknologi finansial modern dengan lekukan karakter yang khas.",
    cssFamily: '"Sora", sans-serif',
    googleSpec: "Sora:wght@400;500;600;700",
    samplePhrase: "Faktur Bisnis Presisi 2026",
  },
  {
    id: "poppins",
    name: "Poppins",
    category: "Modern & Geometris",
    styleTag: "Populer & Ramah",
    description: "Bentuk bulat geometris yang bersahabat, cerah, dan mudah dipindai sekilas.",
    cssFamily: '"Poppins", sans-serif',
    googleSpec: "Poppins:wght@400;500;600;700",
    samplePhrase: "Faktur Bisnis Presisi 2026",
  },
  {
    id: "montserrat",
    name: "Montserrat",
    category: "Modern & Geometris",
    styleTag: "Metropolitan",
    description: "Gaya perkotaan ikonik dengan judul kokoh dan jarak huruf mantap.",
    cssFamily: '"Montserrat", sans-serif',
    googleSpec: "Montserrat:wght@400;500;600;700",
    samplePhrase: "Faktur Bisnis Presisi 2026",
  },
  {
    id: "raleway",
    name: "Raleway",
    category: "Modern & Geometris",
    styleTag: "Anggun Tegas",
    description: "Huruf sans-serif elegan dengan detail huruf W bersilang yang berkelas.",
    cssFamily: '"Raleway", sans-serif',
    googleSpec: "Raleway:wght@400;500;600;700",
    samplePhrase: "Faktur Bisnis Presisi 2026",
  },

  // 2. Editorial & Serif (9)
  {
    id: "playfair-display",
    name: "Playfair Display",
    category: "Editorial & Serif",
    styleTag: "Mewah Klasik",
    description: "Serif berkontras tinggi bergaya butik premium & majalah finansial eksklusif.",
    cssFamily: '"Playfair Display", Georgia, serif',
    googleSpec: "Playfair+Display:wght@400;600;700",
    samplePhrase: "Laporan Eksekutif & Faktur",
  },
  {
    id: "fraunces",
    name: "Fraunces",
    category: "Editorial & Serif",
    styleTag: "Organik Hangat",
    description: "Serif modern berlekuk lembut yang memberi kesan berkarakter dan autentik.",
    cssFamily: '"Fraunces", Georgia, serif',
    googleSpec: "Fraunces:wght@400;600;700",
    samplePhrase: "Laporan Eksekutif & Faktur",
  },
  {
    id: "cormorant-garamond",
    name: "Cormorant Garamond",
    category: "Editorial & Serif",
    styleTag: "Aristokrat",
    description: "Ramping, tinggi, dan mewah — ideal untuk nuansa perusahaan klasik berwibawa.",
    cssFamily: '"Cormorant Garamond", Georgia, serif',
    googleSpec: "Cormorant+Garamond:wght@500;600;700",
    samplePhrase: "Laporan Eksekutif & Faktur",
  },
  {
    id: "lora",
    name: "Lora",
    category: "Editorial & Serif",
    styleTag: "Kaligrafi Modern",
    description: "Serif kontemporer dengan akar kaligrafi halus, sejuk dibaca dalam daftar panjang.",
    cssFamily: '"Lora", Georgia, serif',
    googleSpec: "Lora:wght@400;500;600;700",
    samplePhrase: "Laporan Eksekutif & Faktur",
  },
  {
    id: "merriweather",
    name: "Merriweather",
    category: "Editorial & Serif",
    styleTag: "Jurnal Resmi",
    description: "Dirancang khusus agar tajam dan nyaman dibaca di layar beresolusi tinggi.",
    cssFamily: '"Merriweather", Georgia, serif',
    googleSpec: "Merriweather:wght@400;700",
    samplePhrase: "Laporan Eksekutif & Faktur",
  },
  {
    id: "crimson-pro",
    name: "Crimson Pro",
    category: "Editorial & Serif",
    styleTag: "Buku Klasik",
    description: "Serif editorial berwibawa seperti buku besar akuntansi & kontrak bisnis resmi.",
    cssFamily: '"Crimson Pro", Georgia, serif',
    googleSpec: "Crimson+Pro:wght@400;600;700",
    samplePhrase: "Laporan Eksekutif & Faktur",
  },
  {
    id: "libre-baskerville",
    name: "Libre Baskerville",
    category: "Editorial & Serif",
    styleTag: "Formal Klasik",
    description: "Proporsi lebar dengan garis kaki kokoh yang memancarkan kredibilitas usaha.",
    cssFamily: '"Libre Baskerville", Georgia, serif',
    googleSpec: "Libre+Baskerville:wght@400;700",
    samplePhrase: "Laporan Eksekutif & Faktur",
  },
  {
    id: "cinzel",
    name: "Cinzel",
    category: "Editorial & Serif",
    styleTag: "Monumen Megah",
    description: "Terinspirasi prasasti klasik bergaya mewah, cocok bagi yang menyukai kesan agung.",
    cssFamily: '"Cinzel", Georgia, serif',
    googleSpec: "Cinzel:wght@500;600;700",
    samplePhrase: "Laporan Eksekutif & Faktur",
  },
  {
    id: "abril-fatface",
    name: "Abril Fatface",
    category: "Editorial & Serif",
    styleTag: "Poster Serif",
    description: "Goresan tebal-tipis dramatis bergaya papan nama klasik abad modern.",
    cssFamily: '"Abril Fatface", Georgia, serif',
    googleSpec: "Abril+Fatface",
    samplePhrase: "Laporan Eksekutif & Faktur",
  },

  // 3. Futuristik & Tech (9)
  {
    id: "orbitron",
    name: "Orbitron",
    category: "Futuristik & Tech",
    styleTag: "Sci-Fi Kokpit",
    description: "Gaya futuristik luar angkasa dengan sudut geometris ala layar pesawat masa depan.",
    cssFamily: '"Orbitron", sans-serif',
    googleSpec: "Orbitron:wght@400;600;700",
    samplePhrase: "SISTEM FAKTUR MASA DEPAN",
  },
  {
    id: "rajdhani",
    name: "Rajdhani",
    category: "Futuristik & Tech",
    styleTag: "Tekno Kotak",
    description: "Bentuk persegi modern yang ramping, teknis, dan sangat tajam untuk angka.",
    cssFamily: '"Rajdhani", sans-serif',
    googleSpec: "Rajdhani:wght@500;600;700",
    samplePhrase: "Sistem Faktur Tekno 2026",
  },
  {
    id: "exo-2",
    name: "Exo 2",
    category: "Futuristik & Tech",
    styleTag: "Aerodinamis",
    description: "Teknologi modern yang mengalir cepat dengan sentuhan lengkungan futuristik.",
    cssFamily: '"Exo 2", sans-serif',
    googleSpec: "Exo+2:wght@400;500;600;700",
    samplePhrase: "Sistem Faktur Tekno 2026",
  },
  {
    id: "audiowide",
    name: "Audiowide",
    category: "Futuristik & Tech",
    styleTag: "Cyber Elektro",
    description: "Tipografi digital lebar bergaya elektronik futuristik yang langsung mencuri perhatian.",
    cssFamily: '"Audiowide", sans-serif',
    googleSpec: "Audiowide",
    samplePhrase: "Sistem Faktur Tekno 2026",
  },
  {
    id: "chakra-petch",
    name: "Chakra Petch",
    category: "Futuristik & Tech",
    styleTag: "Mecha Tajam",
    description: "Sudut terpotong presisi bernuansa antarmuka gim dan perangkat keras canggih.",
    cssFamily: '"Chakra Petch", sans-serif',
    googleSpec: "Chakra+Petch:wght@400;500;600;700",
    samplePhrase: "Sistem Faktur Tekno 2026",
  },
  {
    id: "oxanium",
    name: "Oxanium",
    category: "Futuristik & Tech",
    styleTag: "HUD Cyber",
    description: "Geometris persegi dengan karakter teknis yang tetap mudah dibaca dalam ukuran kecil.",
    cssFamily: '"Oxanium", sans-serif',
    googleSpec: "Oxanium:wght@400;500;600;700",
    samplePhrase: "Sistem Faktur Tekno 2026",
  },
  {
    id: "syncopate",
    name: "Syncopate",
    category: "Futuristik & Tech",
    styleTag: "Lebar Avant-Garde",
    description: "Rentang huruf ekstra lebar bernuansa studio desain & teknologi eksperimental.",
    cssFamily: '"Syncopate", sans-serif',
    googleSpec: "Syncopate:wght@400;700",
    samplePhrase: "FAKTUR STUDIO MASA DEPAN",
  },
  {
    id: "teko",
    name: "Teko",
    category: "Futuristik & Tech",
    styleTag: "Industrial Tinggi",
    description: "Tinggi, kotak, dan tegas seperti papan informasi stasiun logistik modern.",
    cssFamily: '"Teko", sans-serif',
    googleSpec: "Teko:wght@400;500;600;700",
    samplePhrase: "Sistem Faktur Tekno 2026",
  },
  {
    id: "michroma",
    name: "Michroma",
    category: "Futuristik & Tech",
    styleTag: "Panel Kendali",
    description: "Karakter lebar minimalis bergaya konsol kokpit dan otomotif futuristik.",
    cssFamily: '"Michroma", sans-serif',
    googleSpec: "Michroma",
    samplePhrase: "Sistem Faktur Tekno 2026",
  },

  // 4. Tegas & Poster (9)
  {
    id: "oswald",
    name: "Oswald",
    category: "Tegas & Poster",
    styleTag: "Kompak Kuat",
    description: "Ramping vertikal sehingga memuat banyak teks tabel dengan gaya headline tegas.",
    cssFamily: '"Oswald", sans-serif',
    googleSpec: "Oswald:wght@400;500;600;700",
    samplePhrase: "Tagihan & Rekap Cepat 2026",
  },
  {
    id: "bebas-neue",
    name: "Bebas Neue",
    category: "Tegas & Poster",
    styleTag: "Sinematik Ikonik",
    description: "Semua huruf tampil berwibawa bergaya poster film dan merek olahraga global.",
    cssFamily: '"Bebas Neue", sans-serif',
    googleSpec: "Bebas+Neue",
    samplePhrase: "TAGIHAN & REKAP CEPAT 2026",
  },
  {
    id: "anton",
    name: "Anton",
    category: "Tegas & Poster",
    styleTag: "Blok Berdampak",
    description: "Bobot ekstra tebal yang membuat angka dan judul tampil dominan penuh energi.",
    cssFamily: '"Anton", sans-serif',
    googleSpec: "Anton",
    samplePhrase: "TAGIHAN & REKAP CEPAT 2026",
  },
  {
    id: "bricolage-grotesque",
    name: "Bricolage Grotesque",
    category: "Tegas & Poster",
    styleTag: "Nyentrik Modern",
    description: "Kombinasi unik antara ketegasan modern dan lekukan ceria berjiwa desain tinggi.",
    cssFamily: '"Bricolage Grotesque", sans-serif',
    googleSpec: "Bricolage+Grotesque:wght@400;600;700",
    samplePhrase: "Tagihan & Rekap Cepat 2026",
  },
  {
    id: "syne",
    name: "Syne",
    category: "Tegas & Poster",
    styleTag: "Seni Kontemporer",
    description: "Siluet lebar dan kontras artistik bergaya galeri desain kontemporer Paris.",
    cssFamily: '"Syne", sans-serif',
    googleSpec: "Syne:wght@500;600;700",
    samplePhrase: "Tagihan & Rekap Cepat 2026",
  },
  {
    id: "righteous",
    name: "Righteous",
    category: "Tegas & Poster",
    styleTag: "Retro Art Deco",
    description: "Geometris klasik era Art Deco dengan sudut unik yang sangat berkarakter.",
    cssFamily: '"Righteous", sans-serif',
    googleSpec: "Righteous",
    samplePhrase: "Tagihan & Rekap Cepat 2026",
  },
  {
    id: "russo-one",
    name: "Russo One",
    category: "Tegas & Poster",
    styleTag: "Sporty Maskulin",
    description: "Kokoh, berotot, dan bertenaga tinggi untuk tampilan antarmuka yang mantap.",
    cssFamily: '"Russo One", sans-serif',
    googleSpec: "Russo+One",
    samplePhrase: "Tagihan & Rekap Cepat 2026",
  },
  {
    id: "bungee",
    name: "Bungee",
    category: "Tegas & Poster",
    styleTag: "Reklame Urban",
    description: "Terinspirasi papan neon kota besar dengan bentuk blok penuh gaya.",
    cssFamily: '"Bungee", sans-serif',
    googleSpec: "Bungee",
    samplePhrase: "TAGIHAN & REKAP 2026",
  },
  {
    id: "black-ops-one",
    name: "Black Ops One",
    category: "Tegas & Poster",
    styleTag: "Stensil Taktis",
    description: "Gaya cetakan stensil berkarakter tangguh untuk nuansa logistik & kargo.",
    cssFamily: '"Black Ops One", sans-serif',
    googleSpec: "Black+Ops+One",
    samplePhrase: "Tagihan & Rekap Cepat 2026",
  },

  // 5. Kreatif & Retro (9)
  {
    id: "fredoka",
    name: "Fredoka",
    category: "Kreatif & Retro",
    styleTag: "Bulat Ceria",
    description: "Huruf bulat empuk yang menyenangkan, segar, dan penuh semangat positif.",
    cssFamily: '"Fredoka", sans-serif',
    googleSpec: "Fredoka:wght@400;500;600;700",
    samplePhrase: "Faktur Ceria & Mengalir 2026",
  },
  {
    id: "comfortaa",
    name: "Comfortaa",
    category: "Kreatif & Retro",
    styleTag: "Lengkung Ramah",
    description: "Geometris membulat yang terasa ringan, hangat, dan akrab untuk bisnis ritel.",
    cssFamily: '"Comfortaa", sans-serif',
    googleSpec: "Comfortaa:wght@400;500;600;700",
    samplePhrase: "Faktur Ceria & Mengalir 2026",
  },
  {
    id: "quicksand",
    name: "Quicksand",
    category: "Kreatif & Retro",
    styleTag: "Ringan Halus",
    description: "Ujung membulat yang lembut dan sejuk di mata untuk penggunaan berjam-jam.",
    cssFamily: '"Quicksand", sans-serif',
    googleSpec: "Quicksand:wght@500;600;700",
    samplePhrase: "Faktur Ceria & Mengalir 2026",
  },
  {
    id: "baloo-2",
    name: "Baloo 2",
    category: "Kreatif & Retro",
    styleTag: "Pop Playful",
    description: "Gaya playful ekspresif dengan lekukan membal yang hidup dan penuh warna.",
    cssFamily: '"Baloo 2", sans-serif',
    googleSpec: "Baloo+2:wght@500;600;700",
    samplePhrase: "Faktur Ceria & Mengalir 2026",
  },
  {
    id: "bangers",
    name: "Bangers",
    category: "Kreatif & Retro",
    styleTag: "Komik Aksi",
    description: "Goresan kuas ala sampul komik klasik yang dinamis dan penuh kejutan.",
    cssFamily: '"Bangers", cursive',
    googleSpec: "Bangers",
    samplePhrase: "Faktur Ceria & Mengalir 2026",
  },
  {
    id: "press-start-2p",
    name: "Press Start 2P",
    category: "Kreatif & Retro",
    styleTag: "Piksel Arcade 8-Bit",
    description: "Font piksel legendaris ala konsol game klasik 8-bit yang sangat unik.",
    cssFamily: '"Press Start 2P", monospace',
    googleSpec: "Press+Start+2P",
    samplePhrase: "ARCADE FAKTUR 8-BIT",
  },
  {
    id: "silkscreen",
    name: "Silkscreen",
    category: "Kreatif & Retro",
    styleTag: "Piksel Crisp",
    description: "Font piksel mikro yang dirancang tetap tajam untuk label dan tabel retro.",
    cssFamily: '"Silkscreen", monospace',
    googleSpec: "Silkscreen:wght@400;700",
    samplePhrase: "Faktur Retro Crisp 2026",
  },
  {
    id: "vt323",
    name: "VT323",
    category: "Kreatif & Retro",
    styleTag: "Terminal CRT",
    description: "Nuansa layar monitor komputer retro era klasik dengan karakter tajam.",
    cssFamily: '"VT323", monospace',
    googleSpec: "VT323",
    samplePhrase: "Faktur Terminal CRT 2026",
  },
  {
    id: "special-elite",
    name: "Special Elite",
    category: "Kreatif & Retro",
    styleTag: "Mesin Tik Vintage",
    description: "Efek tinta mesin tik antik yang autentik seperti kuitansi arsip klasik.",
    cssFamily: '"Special Elite", monospace',
    googleSpec: "Special+Elite",
    samplePhrase: "Faktur Mesin Tik Klasik 2026",
  },

  // 6. Skrip & Monospace (9)
  {
    id: "pacifico",
    name: "Pacifico",
    category: "Skrip & Monospace",
    styleTag: "Kuas Santai",
    description: "Skrip kuas bersambung bergaya santai tropis yang sangat memikat secara visual.",
    cssFamily: '"Pacifico", cursive',
    googleSpec: "Pacifico",
    samplePhrase: "Catatan Usaha & Faktur",
  },
  {
    id: "lobster",
    name: "Lobster",
    category: "Skrip & Monospace",
    styleTag: "Skrip Retro Tebal",
    description: "Tulisan sambung tebal bergaya papan kafe klasik yang penuh percaya diri.",
    cssFamily: '"Lobster", cursive',
    googleSpec: "Lobster",
    samplePhrase: "Catatan Usaha & Faktur",
  },
  {
    id: "caveat",
    name: "Caveat",
    category: "Skrip & Monospace",
    styleTag: "Tulisan Tangan",
    description: "Gaya catatan spidol tangan alami yang terasa personal dan hangat.",
    cssFamily: '"Caveat", cursive',
    googleSpec: "Caveat:wght@500;600;700",
    samplePhrase: "Catatan Usaha & Faktur",
  },
  {
    id: "dancing-script",
    name: "Dancing Script",
    category: "Skrip & Monospace",
    styleTag: "Kaligrafi Luwes",
    description: "Tulisan bersambung anggun dan dinamis layaknya undangan eksklusif.",
    cssFamily: '"Dancing Script", cursive',
    googleSpec: "Dancing+Script:wght@500;600;700",
    samplePhrase: "Catatan Usaha & Faktur",
  },
  {
    id: "patrick-hand",
    name: "Patrick Hand",
    category: "Skrip & Monospace",
    styleTag: "Tulis Tangan Rapi",
    description: "Tulisan tangan yang tetap sangat jelas dan rapi bahkan untuk angka faktur.",
    cssFamily: '"Patrick Hand", cursive',
    googleSpec: "Patrick+Hand",
    samplePhrase: "Catatan Usaha & Faktur",
  },
  {
    id: "kalam",
    name: "Kalam",
    category: "Skrip & Monospace",
    styleTag: "Pena Ekspresif",
    description: "Goresan pena miring yang hidup, kasual, dan mudah dibaca di setiap baris.",
    cssFamily: '"Kalam", cursive',
    googleSpec: "Kalam:wght@400;700",
    samplePhrase: "Catatan Usaha & Faktur",
  },
  {
    id: "jetbrains-mono",
    name: "JetBrains Mono",
    category: "Skrip & Monospace",
    styleTag: "Monospace Pro",
    description: "Monospace favorit engineer: setiap angka & kode faktur sejajar sempurna vertikal.",
    cssFamily: '"JetBrains Mono", monospace',
    googleSpec: "JetBrains+Mono:wght@400;500;600;700",
    samplePhrase: "INV-2026-001 · Rp 12.500.000",
  },
  {
    id: "fira-code",
    name: "Fira Code",
    category: "Skrip & Monospace",
    styleTag: "Monospace Koding",
    description: "Lebar karakter seragam dan presisi untuk pembacaan nominal serta nomor faktur cepat.",
    cssFamily: '"Fira Code", monospace',
    googleSpec: "Fira+Code:wght@400;500;600;700",
    samplePhrase: "INV-2026-001 · Rp 12.500.000",
  },
  {
    id: "space-mono",
    name: "Space Mono",
    category: "Skrip & Monospace",
    styleTag: "Monospace Editorial",
    description: "Monospace geometris retro-modern dengan kesan majalah teknologi & arsitektur.",
    cssFamily: '"Space Mono", monospace',
    googleSpec: "Space+Mono:wght@400;700",
    samplePhrase: "INV-2026-001 · Rp 12.500.000",
  },
];

const FONT_MAP = new Map<string, AppFontMeta>(
  APP_FONT_CATALOG.map((font) => [font.id, font])
);

export function getFontMeta(fontId?: string | null): AppFontMeta {
  if (fontId && FONT_MAP.has(fontId)) {
    return FONT_MAP.get(fontId)!;
  }
  return FONT_MAP.get(DEFAULT_FONT_ID)!;
}

const loadedFontIds = new Set<string>(["plus-jakarta-sans", "jetbrains-mono"]);

export function ensureFontLoaded(fontId?: string | null): void {
  if (typeof document === "undefined") return;
  const meta = getFontMeta(fontId);
  if (loadedFontIds.has(meta.id)) return;
  loadedFontIds.add(meta.id);

  const linkId = `app-gf-${meta.id}`;
  if (document.getElementById(linkId)) return;

  const link = document.createElement("link");
  link.id = linkId;
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${meta.googleSpec}&display=swap`;
  document.head.appendChild(link);
}

const loadedBatches = new Set<string>();

export function ensureFontsBatchLoaded(fonts: AppFontMeta[]): void {
  if (typeof document === "undefined" || fonts.length === 0) return;

  const missing = fonts.filter((f) => !loadedFontIds.has(f.id));
  if (missing.length === 0) return;

  // Load in clean chunks of 9 per stylesheet link to keep URLs compact and fast
  const chunkSize = 9;
  for (let i = 0; i < missing.length; i += chunkSize) {
    const chunk = missing.slice(i, i + chunkSize);
    const batchKey = chunk.map((f) => f.id).join(",");
    chunk.forEach((f) => loadedFontIds.add(f.id));
    if (loadedBatches.has(batchKey)) continue;
    loadedBatches.add(batchKey);

    const familyQuery = chunk.map((f) => `family=${f.googleSpec}`).join("&");
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?${familyQuery}&display=swap`;
    document.head.appendChild(link);
  }
}
