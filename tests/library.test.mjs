import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { accepts, formats, inspectFile, sizeLabel } from '../dist/js/library-data.js'

const limits = { max_bytes: 1000, mime_types: Object.values(formats) }
test('valida extensões, conteúdo, tamanho e obtém a mesma assinatura para nomes diferentes', async () => {
  const pdf = '%PDF-1.7\nDocumento de teste'
  const first = await inspectFile(new File([pdf], 'primeiro.pdf'), limits)
  const next = await inspectFile(new File([pdf], 'renomeado.PDF'), limits)
  assert.equal(first.ext, 'pdf')
  assert.equal(first.fingerprint, next.fingerprint)
  assert.match(first.fingerprint, /^[0-9a-f]{64}$/)
  await assert.rejects(inspectFile(new File(['<script>test</script>'], 'arquivo.pdf'), limits), /conteúdo/)
  await assert.rejects(inspectFile(new File([pdf], 'pretenso.html'), limits), /Formato/)
  await assert.rejects(inspectFile(new File([''], 'vazio.txt'), limits), /até/)
  await assert.rejects(inspectFile(new File([pdf.repeat(100)], 'grande.pdf'), limits), /até/)
  assert.match(accepts, /jpeg/)
  assert.equal(sizeLabel(6291456), '6 MiB')
})

test('manifesto inclui escopo relativo, modo standalone e ícones PNG nas resoluções anunciadas', async () => {
  const manifest = JSON.parse(await readFile(new URL('../dist/manifest.webmanifest', import.meta.url)))
  assert.equal(manifest.scope, './')
  assert.equal(manifest.start_url, './')
  assert.equal(manifest.display, 'standalone')
  for (const icon of manifest.icons) {
    const file = await readFile(new URL('../dist/' + icon.src, import.meta.url))
    const dimension = Number(icon.sizes.split('x')[0])
    assert.equal(file.readUInt32BE(16), dimension)
    assert.equal(file.readUInt32BE(20), dimension)
  }
})
