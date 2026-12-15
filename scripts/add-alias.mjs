// Adds the "@/*" path alias to tsconfig.json and tsconfig.app.json.
// Run once:  node scripts/add-alias.mjs
import fs from 'node:fs'

for (const file of ['tsconfig.json', 'tsconfig.app.json']) {
  if (!fs.existsSync(file)) { console.log(`skip ${file} (not found)`); continue }
  let text = fs.readFileSync(file, 'utf8')
  if (text.includes('"@/*"')) { console.log(`ok   ${file} (already has alias)`); continue }
  const paths = '"paths": { "@/*": ["./src/*"] },'
  if (/"compilerOptions"\s*:\s*\{/.test(text)) {
    text = text.replace(/("compilerOptions"\s*:\s*\{)/, `$1\n    ${paths}`)
  } else {
    // root tsconfig with only "files"/"references": add a compilerOptions block
    text = text.replace(/^\s*\{/, `{\n  "compilerOptions": { ${paths.replace(/,$/, '')} },`)
  }
  fs.writeFileSync(file, text)
  console.log(`done ${file}`)
}
