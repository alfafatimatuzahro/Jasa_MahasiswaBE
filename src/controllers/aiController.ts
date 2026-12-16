import { Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';
import db from '../config/db';

dotenv.config();

const MODELS_PRIORITY = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];

// Kamus sinonim luas sesuai bahasa sehari-hari mahasiswa
const SYNONYMS: Record<string, string[]> = {
  coding: [
    'coding', 'ngoding', 'koding', 'web', 'website', 'aplikasi', 'app', 'mobile',
    'program', 'pemrograman', 'it', 'react', 'flutter', 'laravel', 'node', 'nodejs',
    'frontend', 'front end', 'backend', 'back end', 'fullstack', 'html', 'css',
    'javascript', 'js', 'typescript', 'ts', 'python', 'java', 'php', 'sql', 'database', 'bug', 'error'
  ],
  desain: [
    'desain', 'design', 'ppt', 'powerpoint', 'presentasi', 'slide', 'poster',
    'logo', 'canva', 'grafis', 'ui', 'ux', 'figma', 'banner', 'pamflet', 'brosur',
    'infografis', 'feed', 'instagram', 'ilustrasi', 'edit', 'editing', 'video'
  ],
  data: [
    'data', 'spss', 'skripsi', 'statistik', 'statistika', 'olah', 'mengolah',
    'excel', 'analisis', 'analisa', 'kuesioner', 'regresi', 'validitas', 'reliabilitas', 'tabel', 'grafik'
  ],
  ketik: [
    'ketik', 'ngetik', 'tulis', 'menulis', 'makalah', 'jurnal', 'artikel', 'dokumen',
    'word', 'laporan', 'praktikum', 'paper', 'essay', 'esai', 'parafrase', 'turnitin',
    'rangkum', 'resume', 'translate', 'terjemah', 'inggris'
  ],
  tugas: [
    'tugas', 'joki', 'kuliah', 'matkul', 'ujian', 'kuis', 'quiz', 'uts', 'uas', 'pr', 'bantuan'
  ],
};

// Kata-kata umum yang diabaikan saat ekstraksi kata kunci
const STOP_WORDS = new Set([
  'carikan', 'cari', 'cariin', 'jasa', 'layanan', 'harga', 'harganya', 'budget', 'bajet',
  'yang', 'untuk', 'buat', 'nya', 'bantu', 'bantuin', 'tolong', 'mau', 'butuh', 'perlu',
  'under', 'dibawah', 'bawah', 'diatas', 'atas', 'minimal', 'min', 'maksimal', 'maks', 'max',
  'mulai', 'lebih', 'dari', 'kurang', 'sampai', 'hingga', 'antara', 'kisaran', 'sekitar',
  'ada', 'apa', 'aja', 'saja', 'dong', 'nih', 'kak', 'admin', 'hai', 'halo',
  'semua', 'seluruh', 'daftar', 'list', 'katalog', 'rekomendasi', 'rekomendasiin',
  'paling', 'murah', 'termurah', 'hemat', 'terjangkau', 'mahal', 'termahal', 'bagus', 'terbaik'
]);

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('AI_REQUEST_TIMEOUT')), ms)
    ),
  ]);
}

async function generateWithFallback(ai: GoogleGenAI, baseParams: any) {
  let lastError: any;

  for (const modelName of MODELS_PRIORITY) {
    try {
      return await withTimeout(
        ai.models.generateContent({
          ...baseParams,
          model: modelName,
        }),
        10000
      );
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '');
      const isRetryable =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('429') ||
        msg.includes('AI_REQUEST_TIMEOUT');

      if (isRetryable) {
        continue;
      }
      break;
    }
  }

  throw lastError;
}

function parseNominal(rawNum: string, unit?: string): number {
  const cleanNum = Number(rawNum.replace(/\./g, '').replace(/,/g, ''));
  if (unit && /^(rb|ribu|k)$/i.test(unit)) {
    return cleanNum * 1000;
  }
  return cleanNum < 1000 ? cleanNum * 1000 : cleanNum;
}

function fallbackDatabaseSearch(message: string, services: any[]) {
  if (!services || services.length === 0) {
    return {
      reply: 'Saat ini belum ada jasa yang berstatus aktif di database.',
      recommended_services: [],
    };
  }

  const lower = message.toLowerCase().trim();

  // 1. Deteksi apakah user ingin melihat seluruh katalog jasa
  const isShowAll =
    /(semua\s*jasa|seluruh\s*jasa|tampilkan\s*semua|lihat\s*semua|daftar\s*jasa|list\s*jasa|katalog|jasa\s*apa\s*(aja|saja))/.test(
      lower
    );

  // 2. Deteksi pengurutan harga (termurah / termahal)
  const sortCheapest = /(termurah|paling\s*murah|murah|hemat|terjangkau)/.test(lower);
  const sortExpensive = /(termahal|paling\s*mahal|mahal|premium)/.test(lower);

  // 3. Deteksi rentang harga (contoh: "20rb sampai 60rb" atau "20k - 50k")
  let minBudget: number | null = null;
  let maxBudget: number | null = null;
  let targetBudget: number | null = null;

  const rangeMatch = lower.match(
    /(\d[\d.]*)\s*(rb|ribu|k)?\s*(?:-|sampai|hingga|sd|s\/d)\s*(\d[\d.]*)\s*(rb|ribu|k)?/
  );

  if (rangeMatch) {
    const val1 = parseNominal(rangeMatch[1], rangeMatch[2] || rangeMatch[4]);
    const val2 = parseNominal(rangeMatch[3], rangeMatch[4]);
    minBudget = Math.min(val1, val2);
    maxBudget = Math.max(val1, val2);
  } else {
    const singleMatch = lower.match(/(\d[\d.]*)\s*(rb|ribu|k)?/);
    if (singleMatch) {
      const amount = parseNominal(singleMatch[1], singleMatch[2]);
      const isMin = /(ke\s*atas|keatas|minimal|min|lebih\s*dari|di\s*atas|diatas|mulai)/.test(lower);
      const isMax = /(under|di\s*bawah|dibawah|maksimal|maks|max|kurang\s*dari)/.test(lower);

      if (isMin) {
        minBudget = amount;
      } else if (isMax) {
        maxBudget = amount;
      } else {
        targetBudget = amount;
        maxBudget = amount;
      }
    }
  }

  // 4. Ekstraksi kata kunci bersih
  const cleanedTokens = lower
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w) && !/^\d+(rb|ribu|k)?$/.test(w));

  const keywords = [...cleanedTokens];
  if (lower.includes('front end')) keywords.push('front end');
  if (lower.includes('back end')) keywords.push('back end');

  // 5. Hitung skor relevansi tiap jasa berdasarkan kecocokan judul, kategori, & deskripsi
  const calculateRelevanceScore = (s: any): number => {
    if (isShowAll || keywords.length === 0) return 1;

    const title = String(s.title || '').toLowerCase();
    const category = String(s.category || '').toLowerCase();
    const desc = String(s.description || '').toLowerCase();

    let score = 0;
    for (const kw of keywords) {
      const expandedTerms = SYNONYMS[kw] || [kw];
      for (const term of expandedTerms) {
        if (title.includes(term)) score += 5;
        if (category.includes(term)) score += 3;
        if (desc.includes(term)) score += 1;
      }
    }
    return score;
  };

  const matchBudget = (s: any): boolean => {
    const price = Number(s.price);
    if (minBudget !== null && price < minBudget) return false;
    if (maxBudget !== null && price > maxBudget) return false;
    return true;
  };

  const sortResults = (list: any[]) => {
    return [...list].sort((a, b) => {
      if (sortCheapest) return Number(a.price) - Number(b.price);
      if (sortExpensive) return Number(b.price) - Number(a.price);
      if (targetBudget !== null) {
        const diffA = Math.abs(Number(a.price) - targetBudget);
        const diffB = Math.abs(Number(b.price) - targetBudget);
        if (diffA !== diffB) return diffA - diffB;
      }
      return b._score - a._score;
    });
  };

  const scoredServices = services.map((s) => ({
    ...s,
    _score: calculateRelevanceScore(s),
  }));

  const formatOutput = (list: any[]) =>
    list.slice(0, 10).map((s) => ({
      id: s.id,
      title: s.title,
      category: s.category,
      price: Number(s.price),
    }));

  let budgetInfo = '';
  if (minBudget !== null && maxBudget !== null) {
    budgetInfo = ` (rentang Rp${minBudget.toLocaleString('id-ID')} – Rp${maxBudget.toLocaleString('id-ID')})`;
  } else if (minBudget !== null) {
    budgetInfo = ` (minimal Rp${minBudget.toLocaleString('id-ID')})`;
  } else if (maxBudget !== null) {
    budgetInfo = ` (maksimal Rp${maxBudget.toLocaleString('id-ID')})`;
  }

  // Skenario A: User minta tampilkan semua jasa
  if (isShowAll && minBudget === null && maxBudget === null) {
    const allSorted = sortResults(scoredServices);
    return {
      reply: `Berikut seluruh ${allSorted.length} layanan jasa yang tersedia saat ini:`,
      recommended_services: formatOutput(allSorted),
    };
  }

  // Skenario B: Cocok kata kunci DAN budget
  const exactMatches = sortResults(
    scoredServices.filter((s) => s._score > 0 && matchBudget(s))
  );

  if (exactMatches.length > 0) {
    const label = sortCheapest
      ? ' dari harga paling terjangkau'
      : sortExpensive
        ? ' dari kategori layanan tertinggi'
        : '';
    return {
      reply: `Berikut rekomendasi jasa yang cocok untukmu${budgetInfo}${label}:`,
      recommended_services: formatOutput(exactMatches),
    };
  }

  // Skenario C: Kata kunci cocok, tapi di luar budget
  const keywordOnlyMatches = sortResults(scoredServices.filter((s) => s._score > 0));
  if (keywordOnlyMatches.length > 0) {
    return {
      reply: `Belum ditemukan jasa yang pas dengan budget tersebut${budgetInfo}, namun berikut pilihan jasa terkait yang tersedia:`,
      recommended_services: formatOutput(keywordOnlyMatches),
    };
  }

  // Skenario D: Budget cocok, tapi kata kunci spesifik tidak ditemukan
  if (minBudget !== null || maxBudget !== null) {
    const budgetOnlyMatches = sortResults(scoredServices.filter((s) => matchBudget(s)));
    if (budgetOnlyMatches.length > 0) {
      return {
        reply: `Berikut pilihan jasa yang masuk dalam budget-mu${budgetInfo}:`,
        recommended_services: formatOutput(budgetOnlyMatches),
      };
    }
  }

  // Skenario E: Kata kunci spesifik tidak ditemukan di database
  if (keywords.length > 0 && !isShowAll) {
    const queryLabel = keywords.join(' ');
    return {
      reply: `Maaf, jasa "${queryLabel}" belum tersedia saat ini di Jasa Mahasiswa. Kamu bisa ketik "semua jasa" untuk melihat layanan yang tersedia saat ini.`,
      recommended_services: [],
    };
  }

  const fallbackAll = sortResults(scoredServices);
  return {
    reply:
      'Berikut daftar jasa yang tersedia di Jasa Mahasiswa. Kamu bisa mencari berdasarkan kategori (Coding, Desain, Tugas, Ketik) atau budget (misal: "jasa desain di bawah 80rb"):',
    recommended_services: formatOutput(fallbackAll),
  };
}

export const chatWithAsistenJasa = async (req: Request, res: Response) => {
  try {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(500).json({
        success: false,
        message: 'GEMINI_API_KEY belum terbaca di .env.',
      });
    }

    const ai = new GoogleGenAI({ apiKey });
    const { message, user_id } = req.body;

    if (!message || !String(message).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Pesan tidak boleh kosong.',
      });
    }

    const [services]: any = await db.query(
      `SELECT 
         s.id, 
         s.judul AS title, 
         COALESCE(c.nama, 'UMUM') AS category, 
         s.harga AS price, 
         s.deskripsi AS description
       FROM services s
       LEFT JOIN categories c ON s.category_id = c.id
       WHERE LOWER(s.status) IN ('aktif', 'approved')`
    );

    const daftarJasaKonteks =
      services.length > 0
        ? JSON.stringify(services)
        : 'Tidak ada jasa yang tersedia saat ini.';

    const systemInstruction = `
Kamu adalah "Asisten Jasa" di aplikasi Jasa Mahasiswa yang ramah, cerdas, dan membantu mahasiswa menemukan jasa terbaik.

DATA DATABASE LAYANAN AKTIF:
${daftarJasaKonteks}

ATURAN WAJIB:
1. Kamu HANYA BOLEH merekomendasikan jasa yang ada di dalam DATA DATABASE LAYANAN AKTIF di atas. DILARANG mengarang nama jasa atau harga di luar data tersebut.
2. Jika user meminta "semua jasa", "lihat semua", atau "katalog", masukkan SEMUA item dari DATA DATABASE ke dalam recommended_services.
3. Pahami maksud/sinonim kebutuhan user secara cerdas (misal: "bikin web / react / flutter" cocok dengan kategori Coding atau Front End; "bikin poster / ppt / canva" cocok dengan Desain; "makalah / laporan / skripsi" cocok dengan Ketik atau Tugas).
4. Jika user menyebut budget (misal "di bawah 50rb", "antara 20rb sampai 80rb", atau "termurah"), saring dan urutkan jasa yang paling sesuai dengan budget tersebut.
5. Jika jasa yang dicari user benar-benar tidak tersedia atau tidak relevan dengan data database (misalnya user mencari jasa menggambar, ojek, atau jasa lain yang tidak ada), katakan dengan jujur dan ramah bahwa jasa tersebut belum tersedia saat ini, dan kosongkan recommended_services ([]).
`;

    let aiData: any;

    try {
      const response = await generateWithFallback(ai, {
        contents: String(message),
        config: {
          systemInstruction,
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: {
                type: Type.STRING,
                description: 'Balasan ramah dan informatif dari Asisten Jasa.',
              },
              recommended_services: {
                type: Type.ARRAY,
                description: 'Daftar jasa dari database yang direkomendasikan.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    category: { type: Type.STRING },
                    price: { type: Type.NUMBER },
                  },
                  required: ['id', 'title', 'category', 'price'],
                },
              },
            },
            required: ['reply', 'recommended_services'],
          },
        },
      });

      aiData = JSON.parse(response?.text || '{}');
    } catch (aiErr: any) {
      console.warn('Gemini padat/timeout/error, beralih ke pencarian cerdas lokal:', aiErr?.message);
      aiData = fallbackDatabaseSearch(String(message), services);
    }

    try {
      await db.query(
        'INSERT INTO ai_search_logs (user_id, query_pencarian, respon_ai) VALUES (?, ?, ?)',
        [user_id || null, String(message), aiData.reply || '']
      );
    } catch (_) {
      // Abaikan jika tabel log belum dibuat
    }

    return res.status(200).json({
      success: true,
      data: aiData,
    });
  } catch (error: any) {
    console.error('Error Asisten Jasa:', error);
    return res.status(500).json({
      success: false,
      message: error?.message || 'Terjadi kesalahan pada Asisten Jasa.',
    });
  }
};
