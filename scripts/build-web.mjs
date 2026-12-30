import { mkdir, copyFile } from 'node:fs/promises';

const files = [
  'index.html',
  'manifest.webmanifest',
  'supabase-config.js',
  'supabase-adapter.js'
];

await mkdir('www', { recursive: true });
for (const file of files) {
  await copyFile(file, `www/${file}`);
}
console.log('Web assets copied to www/');
