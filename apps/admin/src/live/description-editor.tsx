import { useEffect, useId, useState } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Italic, Link2, List, ListOrdered, Undo2, Redo2 } from 'lucide-react';
import { Button, Input, Select } from 'tilework-ui';
import { webUrl, type DescriptionNode } from '@silver-medical/contracts/catalogue-authoring';

const extensions = [StarterKit.configure({
  heading: { levels: [2, 3] },
  link: { openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: value => Boolean(webUrl(value)) },
  blockquote: false, code: false, codeBlock: false, horizontalRule: false, strike: false, underline: false,
})];

export function DescriptionEditor({ text = '', content, onEdit, disabled }: {
  text?: string;
  content?: DescriptionNode;
  onEdit: () => void;
  disabled: boolean;
}) {
  const label = useId();
  const [draft, setDraft] = useState(() => ({
    text, content: content ? JSON.stringify(content) : '',
  }));
  const [link, setLink] = useState<{ url: string; label?: string } | null>(null);
  const [linkError, setLinkError] = useState('');
  const editor = useEditor({
    extensions,
    content: content ?? { type: 'doc', content: text.split(/\r?\n/).map(line =>
      ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) },
    editorProps: { attributes: { role: 'textbox', 'aria-labelledby': label, 'aria-multiline': 'true' } },
    onUpdate({ editor: updated }) {
      setDraft({ text: updated.getText({ blockSeparator: '\n' }), content: JSON.stringify(updated.getJSON()) });
      onEdit();
    },
  });
  const state = useEditorState({ editor, selector: ({ editor: current }) => ({
    bold: current?.isActive('bold') ?? false,
    italic: current?.isActive('italic') ?? false,
    bullet: current?.isActive('bulletList') ?? false,
    ordered: current?.isActive('orderedList') ?? false,
    link: current?.isActive('link') ?? false,
    level: current?.isActive('heading', { level: 2 }) ? '2' : current?.isActive('heading', { level: 3 }) ? '3' : '0',
    undo: current?.can().undo() ?? false,
    redo: current?.can().redo() ?? false,
  }) });
  useEffect(() => { editor?.setEditable(!disabled, false); }, [editor, disabled]);

  function openLink() {
    if (!editor) return;
    setLinkError('');
    const href = editor.getAttributes('link').href;
    setLink({ url: href ?? '', label: editor.state.selection.empty && !href ? '' : undefined });
  }

  function applyLink() {
    if (!editor || !link) return;
    const href = webUrl(link.url.trim());
    if (!href || href.length > 2048) {
      setLinkError('Enter a valid HTTP or HTTPS link.');
      return;
    }
    if (link.label !== undefined) {
      editor.chain().focus().insertContent({ type: 'text', text: link.label.trim() || href, marks: [{ type: 'link', attrs: { href } }] }).run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    }
    setLink(null);
  }

  const controls = [
    { label: 'Bold', icon: Bold, active: state?.bold, run: () => editor?.chain().focus().toggleBold().run() },
    { label: 'Italic', icon: Italic, active: state?.italic, run: () => editor?.chain().focus().toggleItalic().run() },
    { label: 'Bulleted list', icon: List, active: state?.bullet, run: () => editor?.chain().focus().toggleBulletList().run() },
    { label: 'Numbered list', icon: ListOrdered, active: state?.ordered, run: () => editor?.chain().focus().toggleOrderedList().run() },
    { label: 'Insert or edit link', icon: Link2, active: state?.link, run: openLink },
    { label: 'Undo', icon: Undo2, disabled: !state?.undo, run: () => editor?.chain().focus().undo().run() },
    { label: 'Redo', icon: Redo2, disabled: !state?.redo, run: () => editor?.chain().focus().redo().run() },
  ];

  return <div className="author-description">
    <span className="tilework-field-label" id={label}>Description</span>
    <div className="author-description-tools" role="group" aria-label="Description formatting">
      <Select aria-label="Text style" value={state?.level ?? '0'} onChange={event => {
        const value = event.currentTarget.value;
        if (value === '0') editor?.chain().focus().setParagraph().run();
        else editor?.chain().focus().setHeading({ level: value === '2' ? 2 : 3 }).run();
      }}>
        <option value="0">Paragraph</option>
        <option value="2">Heading 2</option>
        <option value="3">Heading 3</option>
      </Select>
      {controls.map(({ label, icon: Icon, active, disabled, run }) =>
        <Button key={label} variant="subtle" type="button" aria-label={label} title={label}
          aria-pressed={active} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={run}>
          <Icon size={17} aria-hidden="true" />
        </Button>)}
    </div>
    {link && <div className="author-description-link">
      {link.label !== undefined && <Input label="Link text" value={link.label} maxLength={4000} autoFocus
        onChange={event => setLink({ ...link, label: event.target.value })} />}
      <Input label="Link URL" type="url" value={link.url} maxLength={2048} autoFocus={link.label === undefined}
        onChange={event => setLink({ ...link, url: event.target.value })}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); applyLink(); } }} />
      {linkError && <p role="alert" className="live-error">{linkError}</p>}
      <div className="button-row">
        <Button type="button" variant="primary" onClick={applyLink}>Apply link</Button>
        {state?.link && <Button type="button" onClick={() => {
          editor?.chain().focus().extendMarkRange('link').unsetLink().run();
          setLink(null);
        }}>Remove link</Button>}
        <Button type="button" variant="subtle" onClick={() => { setLink(null); editor?.commands.focus(); }}>Cancel</Button>
      </div>
    </div>}
    <EditorContent editor={editor} className="author-description-content" />
    <input type="hidden" name="description" value={draft.text} />
    <input type="hidden" name="description-content" value={draft.content} />
  </div>;
}
