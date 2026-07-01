'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { validateFileType } = require('../index');

const TMP = path.join(__dirname, '.tmp');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

let pass = 0;
let fail = 0;

async function check(label, filePath, expectedType, expectedResult) {
  const result = await validateFileType(filePath, expectedType);
  const ok = result === expectedResult;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${label} | got=${result} expected=${expectedResult}`);
}

function write(name, content) {
  const p = path.join(TMP, name);
  fs.writeFileSync(p, content);
  return p;
}

async function main() {
  // ---- Genuine files (use python's stdlib to build real OOXML zips) ----
  const pyScript = `
import zipfile, sys

def make_docx(path):
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="x"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr('word/document.xml', '<w:document/>')

def make_pptx(path):
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="x"><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/></Types>')
        z.writestr('ppt/presentation.xml', '<p:presentation/>')

def make_plain_zip(path):
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('readme.txt', 'just a normal zip, not office')

make_docx('${TMP}/real.docx')
make_pptx('${TMP}/real.pptx')
make_plain_zip('${TMP}/plain.zip')
# adversarial: pptx content renamed to .docx
import shutil
shutil.copy('${TMP}/real.pptx', '${TMP}/fake_renamed.docx')
shutil.copy('${TMP}/real.docx', '${TMP}/fake_renamed.pptx')
`;
  fs.writeFileSync(path.join(TMP, 'gen.py'), pyScript);
  execSync(`python3 ${path.join(TMP, 'gen.py')}`);

  write('real.html', '<!DOCTYPE html><html><head><title>T</title></head><body><p>hi</p></body></html>');
  write('fragment.html', '<div class="card"><p>just a snippet, no root tags</p></div>');
  write('real.md', '# Title\n\nSome **bold** text and a [link](https://example.com).\n\n- item one\n- item two\n');
  write('plain_prose.md', 'Just some plain prose with no markdown syntax at all. Still valid CommonMark.');
  write('fake_html_as_md.md', '<!DOCTYPE html><html><head></head><body>this is actually full html</body></html>');
  write('renamed_txt_as_docx.docx', 'I am just a plain text file pretending to be a docx');
  write('renamed_png_as_html.html', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0,0,0,0]));
  write('empty.md', '');
  write('binary_garbage.docx', Buffer.from([1,2,3,0,255,254,253,0,0,9,8,7]));

  // ---- Genuine positives ----
  await check('real.docx as docx', path.join(TMP, 'real.docx'), 'docx', true);
  await check('real.pptx as pptx', path.join(TMP, 'real.pptx'), 'pptx', true);
  await check('real.html as html', path.join(TMP, 'real.html'), 'html', true);
  await check('real.md as md', path.join(TMP, 'real.md'), 'md', true);
  await check('plain_prose.md as md (no syntax, still valid)', path.join(TMP, 'plain_prose.md'), 'md', true);

  // ---- Cross-type / adversarial negatives (must NOT slip through) ----
  await check('pptx renamed to .docx, validated as docx', path.join(TMP, 'fake_renamed.docx'), 'docx', false);
  await check('docx renamed to .pptx, validated as pptx', path.join(TMP, 'fake_renamed.pptx'), 'pptx', false);
  await check('plain zip validated as docx', path.join(TMP, 'plain.zip'), 'docx', false);
  await check('plain text renamed .docx', path.join(TMP, 'renamed_txt_as_docx.docx'), 'docx', false);
  await check('PNG bytes renamed .html', path.join(TMP, 'renamed_png_as_html.html'), 'html', false);
  await check('bare fragment (no doctype/html root) as html', path.join(TMP, 'fragment.html'), 'html', false);
  await check('full html document validated as md', path.join(TMP, 'fake_html_as_md.md'), 'md', false);
  await check('empty file as md', path.join(TMP, 'empty.md'), 'md', false);
  await check('binary garbage as docx', path.join(TMP, 'binary_garbage.docx'), 'docx', false);
  await check('real.docx validated as pptx (wrong expected type)', path.join(TMP, 'real.docx'), 'pptx', false);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exitCode = 1;
}

main();
