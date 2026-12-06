import { mergeAttributes, Node } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { FormulaNodeView } from './FormulaNodeView';
import katex from 'katex';

export const FormulaExtension = Node.create({
  name: 'formula',

  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: '',
      },
      isBlock: {
        default: false,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-type="formula"]',
      },
      {
        tag: 'div[data-type="formula"]',
      }
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    // When exporting, render KaTeX to string so it works in the standalone HTML
    const latex = node.attrs.latex || '';
    const isBlock = node.attrs.isBlock;
    
    let renderedMath = '';
    if (latex) {
      try {
        renderedMath = katex.renderToString(latex, {
          displayMode: isBlock,
          throwOnError: false,
        });
      } catch (err) {
        renderedMath = err.message;
      }
    }

    // Render it as a span or div with the rendered math inside, and store raw latex in data attribute
    return [
      isBlock ? 'div' : 'span',
      mergeAttributes(HTMLAttributes, { 
        'data-type': 'formula', 
        'data-latex': latex,
        'data-block': isBlock ? 'true' : 'false'
      }),
      // We inject raw HTML for the exported document
      // TipTap's renderHTML handles arrays where strings are raw text, but if we need HTML, we might need a workaround.
      // Actually, TipTap allows an object `{ HTMLAttributes, content }` but it expects ProseMirror nodes for content.
      // To output raw HTML strings in TipTap `getHTML()`, we can just output it as a text node if it wasn't escaped,
      // but standard TipTap will escape strings.
      // We'll wrap the renderedMath in an unescaped element or rely on our HTML export post-processor, 
      // OR TipTap's HTML generation doesn't let us easily insert unescaped raw HTML from a node.
      // BUT, TipTap's renderHTML is for DOM output. If we just output the latex in data-attribute, our custom export function can replace it.
      // Wait, can we return an array representing DOM nodes? No, Katex renders complex DOM.
      // We will let the export logic parse the `<span data-type="formula" data-latex="...">` and replace it with rendered HTML!
      isBlock ? `$$${latex}$$` : `$${latex}$` 
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FormulaNodeView);
  },

  addKeyboardShortcuts() {
    return {
      'Mod-m': () => this.editor.commands.insertContent({ type: this.name, attrs: { latex: '' } }),
    };
  },
});
