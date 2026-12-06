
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

make_docx('T:\Coding\Orbit\electron\file-type-validators\test\.tmp/real.docx')
make_pptx('T:\Coding\Orbit\electron\file-type-validators\test\.tmp/real.pptx')
make_plain_zip('T:\Coding\Orbit\electron\file-type-validators\test\.tmp/plain.zip')
# adversarial: pptx content renamed to .docx
import shutil
shutil.copy('T:\Coding\Orbit\electron\file-type-validators\test\.tmp/real.pptx', 'T:\Coding\Orbit\electron\file-type-validators\test\.tmp/fake_renamed.docx')
shutil.copy('T:\Coding\Orbit\electron\file-type-validators\test\.tmp/real.docx', 'T:\Coding\Orbit\electron\file-type-validators\test\.tmp/fake_renamed.pptx')
