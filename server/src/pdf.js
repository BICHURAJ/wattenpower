import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// Word (.docx) to PDF, for the works order's "Download PDF". LibreOffice does
// the converting, so the PDF looks like the Word template; the Docker image
// installs it (server/Dockerfile). Elsewhere, install LibreOffice or set
// SOFFICE_PATH. On Windows without LibreOffice, Microsoft Word is used if it's
// installed (handy on a developer's PC).

const TIMEOUT_MS = 90 * 1000
const MAX_AT_ONCE = 2 // each conversion starts its own office process

const CANDIDATES = [
  process.env.SOFFICE_PATH,
  '/usr/bin/soffice', '/usr/bin/libreoffice', '/usr/lib/libreoffice/program/soffice',
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
].filter(Boolean)

const soffice = () => CANDIDATES.find((p) => existsSync(p)) || null

/** A converter is there (or, on Windows, might be: Word is only found by trying). */
export const pdfAvailable = () => Boolean(soffice()) || process.platform === 'win32'

export class PdfError extends Error {
  constructor(message) { super(message); this.status = 503 }
}

function run(command, args, { env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000) })
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new PdfError('Making the PDF took too long. Please try again.')) }, TIMEOUT_MS)
    child.on('error', (err) => { clearTimeout(timer); reject(err) })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error('exit ' + code + ': ' + stderr.trim()))
    })
  })
}

async function withLibreOffice(bin, dir, input) {
  // Its own profile folder, so two conversions can run at once.
  const profile = pathToFileURL(path.join(dir, 'profile')).href
  await run(bin, ['-env:UserInstallation=' + profile, '--headless', '--norestore', '--nologo', '--convert-to', 'pdf', '--outdir', dir, input])
}

// Paths go in through the environment, never into the script text.
const WORD_SCRIPT = `
$ErrorActionPreference = 'Stop'
$word = New-Object -ComObject Word.Application
try {
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Open($env:WP_DOCX, $false, $true)
  $doc.SaveAs([ref]$env:WP_PDF, [ref]17)
  $doc.Close($false)
} finally { $word.Quit() }
`

async function withWord(dir, input, output) {
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WORD_SCRIPT], { env: { WP_DOCX: input, WP_PDF: output } })
}

let running = 0
const waiting = []
async function slot(fn) {
  if (running >= MAX_AT_ONCE) await new Promise((resolve) => waiting.push(resolve))
  running++
  try { return await fn() } finally {
    running--
    waiting.shift()?.()
  }
}

/** The .docx Buffer as a PDF Buffer. Throws a PdfError (503) when it can't be done here. */
export function docxToPdf(docx) {
  return slot(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'wp-pdf-'))
    try {
      const input = path.join(dir, 'document.docx')
      const output = path.join(dir, 'document.pdf')
      await writeFile(input, docx)
      const bin = soffice()
      try {
        if (bin) await withLibreOffice(bin, dir, input)
        else if (process.platform === 'win32') await withWord(dir, input, output)
        else throw new PdfError('PDFs can’t be made on this server: LibreOffice isn’t installed (see the README).')
      } catch (err) {
        if (err instanceof PdfError) throw err
        console.error('[pdf] conversion failed:', err.message)
        throw new PdfError(bin ? 'The PDF couldn’t be made. Please try again, or download the Word file.'
          : 'PDFs can’t be made on this computer: install LibreOffice (or Microsoft Word), or download the Word file.')
      }
      const pdf = await readFile(output).catch(() => null)
      if (!pdf || pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new PdfError('The PDF couldn’t be made. Please try again, or download the Word file.')
      return pdf
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  })
}
