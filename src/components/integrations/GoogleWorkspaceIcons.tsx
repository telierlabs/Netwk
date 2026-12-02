// Simpan sebagai: src/components/integrations/GoogleWorkspaceIcons.tsx
// Icon Google Docs & Google Sheets ASLI (bukan gambar buatan sendiri).
//
// Sumber default: logo resmi yang disajikan Composio (logo_url toolkit-nya).
// Kalau nanti mau pakai file sendiri (lebih cepat & tidak bergantung ke luar), download SVG resminya,
// taruh di folder public/icons/ lalu ganti dua konstanta ini jadi:
//   '/icons/google-docs.svg'  dan  '/icons/google-sheets.svg'
export const GOOGLE_DOCS_ICON_SRC = 'https://logos.composio.dev/api/googledocs';
export const GOOGLE_SHEETS_ICON_SRC = 'https://logos.composio.dev/api/googlesheets';

import React from 'react';

const BrandImg: React.FC<{ src: string; size: number }> = ({ src, size }) => (
  <img
    src={src}
    width={size}
    height={size}
    alt=""
    aria-hidden="true"
    draggable={false}
    style={{ width: size, height: size, objectFit: 'contain', display: 'block' }}
  />
);

export const GoogleDocsIcon: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <BrandImg src={GOOGLE_DOCS_ICON_SRC} size={size} />
);

export const GoogleSheetsIcon: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <BrandImg src={GOOGLE_SHEETS_ICON_SRC} size={size} />
);
