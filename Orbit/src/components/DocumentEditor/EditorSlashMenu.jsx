import React, { useState, useEffect, useCallback } from 'react';
import { 
  Heading1, Heading2, Heading3, 
  Image as ImageIcon, Table as TableIcon, 
  FunctionSquare, CheckSquare, Code, Minus
} from 'lucide-react';

const MENU_ITEMS = [
  { id: 'h1', label: 'Heading 1', icon: Heading1, action: (editor) => editor.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: 'h2', label: 'Heading 2', icon: Heading2, action: (editor) => editor.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: 'h3', label: 'Heading 3', icon: Heading3, action: (editor) => editor.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: 'formula', label: 'Formula', icon: FunctionSquare, action: (editor) => editor.chain().focus().insertContent({ type: 'formula', attrs: { isBlock: true, latex: '' } }).run() },
  { id: 'checklist', label: 'Checklist', icon: CheckSquare, action: (editor) => editor.chain().focus().toggleTaskList().run() },
  { id: 'table', label: 'Table', icon: TableIcon, action: (editor) => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: 'image', label: 'Image', icon: ImageIcon, action: () => {
      // We will handle this by opening a file picker manually or relying on drag/drop
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = (e) => {
        const file = e.target.files[0];
        if (file) {
          // Trigger a custom event that our DocumentEditor can listen to, or we can just import fileToBase64 here
          document.dispatchEvent(new CustomEvent('insert-editor-image', { detail: { file } }));
        }
      };
      input.click();
    }
  },
  { id: 'code', label: 'Code Block', icon: Code, action: (editor) => editor.chain().focus().toggleCodeBlock().run() },
  { id: 'divider', label: 'Divider', icon: Minus, action: (editor) => editor.chain().focus().setHorizontalRule().run() },
];

export const EditorSlashMenu = ({ editor }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const filteredItems = MENU_ITEMS.filter(item => 
    item.label.toLowerCase().includes(query.toLowerCase())
  );

  const checkSlashCommand = useCallback(() => {
    if (!editor) return;
    const { selection } = editor.state;
    const { $head } = selection;
    
    // Get the current line text
    const textBefore = $head.parent.textContent.slice(0, $head.parentOffset);
    
    // Simple regex to match / followed by word characters
    const match = textBefore.match(/^\/([a-zA-Z]*)$/);
    
    if (match) {
      // Get exact cursor coordinates using DOM
      const coords = editor.view.coordsAtPos($head.pos);
      // Adjust for scroll and parent positioning roughly
      setPosition({ 
        top: coords.bottom + window.scrollY, 
        left: coords.left + window.scrollX 
      });
      setQuery(match[1]);
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    
    editor.on('update', checkSlashCommand);
    editor.on('selectionUpdate', checkSlashCommand);

    return () => {
      editor.off('update', checkSlashCommand);
      editor.off('selectionUpdate', checkSlashCommand);
    };
  }, [editor, checkSlashCommand]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!isOpen) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filteredItems.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = filteredItems[selectedIndex];
        if (item) {
          executeCommand(item);
        }
      } else if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, filteredItems, selectedIndex]);

  const executeCommand = (item) => {
    // Delete the slash command text
    const { selection } = editor.state;
    const { $head } = selection;
    editor.chain().focus().deleteRange({
      from: $head.pos - query.length - 1,
      to: $head.pos,
    }).run();

    // Execute the action
    item.action(editor);
    setIsOpen(false);
    setQuery('');
  };

  if (!isOpen || filteredItems.length === 0) return null;

  return (
    <div 
      className="absolute z-50 w-64 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 py-2 max-h-80 overflow-y-auto"
      style={{ top: position.top + 5, left: position.left }}
    >
      <div className="px-3 pb-2 text-xs font-semibold text-gray-500 uppercase tracking-wider">
        Blocks
      </div>
      {filteredItems.map((item, index) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            className={`w-full flex items-center px-3 py-2 text-sm text-left transition-colors ${
              index === selectedIndex 
                ? 'bg-blue-50 dark:bg-gray-700 text-blue-700 dark:text-blue-300' 
                : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
            onClick={() => executeCommand(item)}
            onMouseEnter={() => setSelectedIndex(index)}
          >
            <div className="w-6 h-6 mr-3 flex items-center justify-center bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded">
              <Icon size={14} />
            </div>
            {item.label}
          </button>
        );
      })}
    </div>
  );
};
