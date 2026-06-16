import React, { useState, useRef, useEffect } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

export const FormulaNodeView = (props) => {
  const { node, updateAttributes, selected } = props;
  const { latex, isBlock } = node.attrs;
  
  const [isEditing, setIsEditing] = useState(false);
  const [inputValue, setInputValue] = useState(latex);
  const inputRef = useRef(null);
  const previewRef = useRef(null);

  // Render KaTeX for preview
  useEffect(() => {
    if (previewRef.current && latex) {
      try {
        katex.render(latex, previewRef.current, {
          displayMode: isBlock,
          throwOnError: false,
        });
      } catch (err) {
        previewRef.current.innerText = err.message;
      }
    } else if (previewRef.current && !latex) {
      previewRef.current.innerText = "Empty formula";
    }
  }, [latex, isBlock]);

  // Focus input when editing
  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isEditing]);

  const handleDoubleClick = () => {
    setIsEditing(true);
    setInputValue(latex);
  };

  const handleChange = (e) => {
    setInputValue(e.target.value);
  };

  const handleBlur = () => {
    setIsEditing(false);
    updateAttributes({ latex: inputValue });
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleBlur();
    }
    if (e.key === 'Escape') {
      setIsEditing(false);
      setInputValue(latex); // Revert changes
    }
  };

  return (
    <NodeViewWrapper 
      className={`react-component ${selected ? 'ProseMirror-selectednode' : ''} ${isBlock ? 'block text-center my-4' : 'inline-block mx-1'}`}
      as={isBlock ? 'div' : 'span'}
    >
      {isEditing ? (
        <span className="relative inline-flex items-center">
          <input
            ref={inputRef}
            type="text"
            className="border border-blue-500 rounded px-2 py-1 bg-white dark:bg-gray-800 dark:text-gray-200 text-sm outline-none min-w-[150px] font-mono shadow-sm z-10"
            value={inputValue}
            onChange={handleChange}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            placeholder="Type LaTeX..."
          />
          {/* We could add a live preview tooltip here, but for simplicity, the blur updates the actual content */}
        </span>
      ) : (
        <span 
          ref={previewRef}
          onDoubleClick={handleDoubleClick}
          onClick={() => setIsEditing(true)}
          className={`cursor-pointer px-1 py-0.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors ${!latex ? 'text-gray-400 italic' : ''}`}
        >
          {!latex && (isBlock ? 'Click to add math formula' : 'f(x)')}
        </span>
      )}
    </NodeViewWrapper>
  );
};
