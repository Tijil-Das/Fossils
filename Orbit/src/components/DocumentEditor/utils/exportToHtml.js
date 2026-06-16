export const exportToHtml = (editor) => {
  const contentHtml = editor.getHTML();
  
  const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Document Export</title>
  
  <!-- KaTeX CSS for rendering formulas offline if downloaded, or via CDN -->
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.css" integrity="sha384-GvrOXuhMATgEsSwCs4smul74iXGOixntILdUW9XmUC6+HX0sLNAK3q71bZlhz80W" crossorigin="anonymous">

  <style>
    /* Minimal styling for the exported document */
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      line-height: 1.6;
      color: #333;
      max-width: 800px;
      margin: 0 auto;
      padding: 40px 20px;
      background-color: #fdfdfd;
    }
    
    img {
      max-width: 100%;
      height: auto;
      border-radius: 4px;
      display: block;
      margin: 1rem auto;
    }
    
    h1, h2, h3 {
      color: #111;
      margin-top: 1.5em;
      margin-bottom: 0.5em;
    }
    
    blockquote {
      border-left: 4px solid #ddd;
      padding-left: 1em;
      color: #555;
      margin-left: 0;
      font-style: italic;
    }
    
    pre {
      background: #f4f4f4;
      padding: 1em;
      border-radius: 4px;
      overflow-x: auto;
    }
    
    code {
      font-family: Consolas, Monaco, 'Andale Mono', 'Ubuntu Mono', monospace;
      font-size: 0.9em;
      background: #f4f4f4;
      padding: 0.2em 0.4em;
      border-radius: 3px;
    }
    
    pre code {
      background: none;
      padding: 0;
    }
    
    table {
      border-collapse: collapse;
      width: 100%;
      margin: 1em 0;
    }
    
    table, th, td {
      border: 1px solid #ddd;
    }
    
    th, td {
      padding: 8px 12px;
      text-align: left;
    }
    
    th {
      background-color: #f9f9f9;
    }
    
    ul, ol {
      padding-left: 2em;
    }
    
    ul[data-type="taskList"] {
      list-style: none;
      padding-left: 0;
    }
    
    ul[data-type="taskList"] li {
      display: flex;
      align-items: flex-start;
      margin-bottom: 0.5em;
    }
    
    ul[data-type="taskList"] li input[type="checkbox"] {
      margin-top: 0.3em;
      margin-right: 0.5em;
    }
    
    hr {
      border: 0;
      border-top: 1px solid #eee;
      margin: 2em 0;
    }

    /* Alignment */
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .text-left { text-align: left; }
    
    /* Formulas */
    span[data-type="formula"] {
      display: inline-block;
      margin: 0 0.1em;
    }
    
    div[data-type="formula"] {
      display: block;
      text-align: center;
      margin: 1em 0;
    }
  </style>
</head>
<body>
  ${contentHtml}
  
  <script>
    // In TipTap output, our custom formula extension outputs the rendered HTML
    // However, if we need to do any post-processing, we can do it here.
    // E.g. handling checkboxes in task lists
    document.querySelectorAll('ul[data-type="taskList"] li').forEach(li => {
      const isChecked = li.getAttribute('data-checked') === 'true';
      const checkbox = li.querySelector('input[type="checkbox"]');
      if (checkbox) {
        checkbox.checked = isChecked;
        checkbox.disabled = true;
      }
    });
  </script>
</body>
</html>`;

  // Download the file
  const blob = new Blob([fullHtml], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `document_export_${new Date().getTime()}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
