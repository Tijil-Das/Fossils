import glob
import re

loader_html = '''  <div id="page-loader">
    <img src="assets/images/Orbit_Logo(512x512).png" alt="Loading..." />
  </div>'''

for file_path in glob.glob('**/*.html', recursive=True):
    with open(file_path, 'r', encoding='utf-8') as f:
        content = f.read()

    if '<div id="page-loader">' not in content:
        # insert after <body...>
        content = re.sub(r'(<body[^>]*>)', r'\1\n' + loader_html, content, count=1, flags=re.IGNORECASE)
        with open(file_path, 'w', encoding='utf-8') as f:
            f.write(content)
