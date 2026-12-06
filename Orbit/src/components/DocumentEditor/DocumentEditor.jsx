import React, { useEffect, useState, useCallback } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Underline } from '@tiptap/extension-underline';
import { TextAlign } from '@tiptap/extension-text-align';
import { Image } from '@tiptap/extension-image';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableCell } from '@tiptap/extension-table-cell';
import { TaskList } from '@tiptap/extension-task-list';
import { TaskItem } from '@tiptap/extension-task-item';
import { Link } from '@tiptap/extension-link';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { common, createLowlight } from 'lowlight';
import { Download, Check } from 'lucide-react';

import { EditorBubbleMenu } from './EditorBubbleMenu';
import { EditorSlashMenu } from './EditorSlashMenu';
import { FormulaExtension } from './extensions/FormulaExtension';
import { fileToBase64, resizeImage } from './utils/imageUpload';
import { exportToHtml } from './utils/exportToHtml';

const lowlight = createLowlight(common);

const STORAGE_KEY = 'orbit-document-editor-autosave';

export const DocumentEditor = () => {
  const [saveStatus, setSaveStatus] = useState('Saved');

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false, // We use lowlight
      }),
      Underline,
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      Image.configure({
        inline: true,
        allowBase64: true,
      }),
      Table.configure({
        resizable: true,
      }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
      Link.configure({
        openOnClick: false,
      }),
      CodeBlockLowlight.configure({
        lowlight,
      }),
      FormulaExtension,
    ],
    content: '',
    editorProps: {
      attributes: {
        class: 'prose prose-sm sm:prose-base lg:prose-lg xl:prose-xl focus:outline-none dark:prose-invert max-w-none min-h-[500px]',
      },
      handlePaste: (view, event, slice) => {
        const items = Array.from(event.clipboardData?.items || []);
        const imageItems = items.filter(item => item.type.startsWith('image'));
        
        if (imageItems.length > 0) {
          event.preventDefault();
          imageItems.forEach(async (item) => {
            const file = item.getAsFile();
            if (file) {
              const base64 = await fileToBase64(file);
              const compressed = await resizeImage(base64);
              view.dispatch(view.state.tr.replaceSelectionWith(view.state.schema.nodes.image.create({ src: compressed })));
            }
          });
          return true;
        }
        return false;
      },
      handleDrop: (view, event, slice, moved) => {
        if (!moved && event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]) {
          const files = Array.from(event.dataTransfer.files);
          const imageFiles = files.filter(file => file.type.startsWith('image'));
          
          if (imageFiles.length > 0) {
            event.preventDefault();
            imageFiles.forEach(async (file) => {
              const base64 = await fileToBase64(file);
              const compressed = await resizeImage(base64);
              const { schema } = view.state;
              const coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY });
              if (coordinates) {
                view.dispatch(view.state.tr.insert(coordinates.pos, schema.nodes.image.create({ src: compressed })));
              }
            });
            return true;
          }
        }
        return false;
      }
    },
    onUpdate: ({ editor }) => {
      setSaveStatus('Saving...');
      debouncedSave(editor.getJSON());
    },
  });

  // Autosave
  const debouncedSave = useCallback(
    // Simple debounce
    (() => {
      let timeout;
      return (json) => {
        clearTimeout(timeout);
        timeout = setTimeout(() => {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(json));
          setSaveStatus('Saved');
        }, 1000);
      };
    })(),
    []
  );

  // Load from local storage on mount
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && editor) {
      try {
        const json = JSON.parse(saved);
        // Only set content if we have something valid to prevent overwriting with empty
        if (json && Object.keys(json).length > 0) {
          editor.commands.setContent(json, false);
        }
      } catch (e) {
        console.error("Error loading document from local storage", e);
      }
    }
  }, [editor]);

  // Handle custom image insertion event from SlashMenu
  useEffect(() => {
    const handleInsertImage = async (e) => {
      const { file } = e.detail;
      if (file && editor) {
        const base64 = await fileToBase64(file);
        const compressed = await resizeImage(base64);
        editor.chain().focus().setImage({ src: compressed }).run();
      }
    };
    document.addEventListener('insert-editor-image', handleInsertImage);
    return () => document.removeEventListener('insert-editor-image', handleInsertImage);
  }, [editor]);

  if (!editor) {
    return null;
  }

  return (
    <div className="relative w-full max-w-4xl mx-auto py-12 px-8 bg-white dark:bg-[#1e1e1e] min-h-screen">
      {/* Top Header Controls */}
      <div className="absolute top-4 right-8 flex items-center space-x-4 z-10">
        <div className="flex items-center text-xs text-gray-400 dark:text-gray-500">
          {saveStatus === 'Saved' ? <Check size={14} className="mr-1" /> : null}
          {saveStatus}
        </div>
        <button
          onClick={() => exportToHtml(editor)}
          className="flex items-center px-3 py-1.5 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded text-sm font-medium transition-colors"
        >
          <Download size={16} className="mr-2" />
          Export HTML
        </button>
      </div>

      {/* Editor Main Area */}
      <div className="mt-8">
        <EditorBubbleMenu editor={editor} />
        <EditorSlashMenu editor={editor} />
        <EditorContent editor={editor} />
      </div>
    </div>
  );
};
