import ReactQuill from 'react-quill';
import './signatureOverlay.css';

const Quill = ReactQuill.Quill;
const Embed = Quill.import('blots/embed');

class SignatureOverlayBlot extends Embed {
  static blotName = 'signatureOverlay';

  static tagName = 'span';

  static className = 'document-signature-overlay';

  static create(value = {}) {
    const node = super.create();
    const imageUrl = value.imageUrl || '';
    const left = Number(value.left) || 0;
    const top = Number(value.top) || 0;
    const width = Number(value.width) || 220;

    node.setAttribute('data-image-url', imageUrl);
    node.setAttribute('data-left', String(left));
    node.setAttribute('data-top', String(top));
    node.setAttribute('data-width', String(width));
    node.style.position = 'absolute';
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
    node.style.width = `${width}px`;
    node.style.zIndex = '5';
    node.style.display = 'block';

    const image = document.createElement('img');
    image.src = imageUrl;
    image.alt = 'Saved signature';
    image.draggable = false;
    image.style.display = 'block';
    image.style.width = '100%';
    image.style.height = 'auto';
    node.appendChild(image);

    return node;
  }

  static value(node) {
    return {
      imageUrl: node.getAttribute('data-image-url') || '',
      left: Number(node.getAttribute('data-left')) || 0,
      top: Number(node.getAttribute('data-top')) || 0,
      width: Number(node.getAttribute('data-width')) || 220
    };
  }
}

export const startSignatureOverlayDrag = (event, editorRef, dragRef, minLeft = 0) => {
  const target = event.target instanceof Element
    ? event.target.closest('.document-signature-overlay')
    : null;
  const quill = editorRef.current?.getEditor();
  if (!target || !quill) {
    return;
  }

  const editorBounds = quill.root.getBoundingClientRect();
  const left = Number(target.getAttribute('data-left')) || 0;
  const top = Number(target.getAttribute('data-top')) || 0;
  dragRef.current = {
    node: target,
    pointerId: event.pointerId,
    offsetX: event.clientX - editorBounds.left - left,
    offsetY: event.clientY - editorBounds.top - top,
    minLeft
  };
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.setPointerCapture(event.pointerId);
};

export const moveSignatureOverlayDrag = (event, editorRef, dragRef) => {
  const drag = dragRef.current;
  if (!drag || drag.pointerId !== event.pointerId) {
    return;
  }

  const quill = editorRef.current?.getEditor();
  if (!quill) {
    return;
  }

  const editorBounds = quill.root.getBoundingClientRect();
  const left = Math.max(drag.minLeft, Math.round(event.clientX - editorBounds.left - drag.offsetX));
  const top = Math.max(0, Math.round(event.clientY - editorBounds.top - drag.offsetY));
  drag.node.setAttribute('data-left', String(left));
  drag.node.setAttribute('data-top', String(top));
  drag.node.style.left = `${left}px`;
  drag.node.style.top = `${top}px`;
  event.preventDefault();
};

export const finishSignatureOverlayDrag = (event, editorRef, dragRef, onCommit) => {
  const drag = dragRef.current;
  if (!drag || (event && drag.pointerId !== event.pointerId)) {
    return;
  }

  dragRef.current = null;
  const quill = editorRef.current?.getEditor();
  if (!quill) {
    return;
  }

  const blot = ReactQuill.Quill.find(drag.node);
  if (!blot) {
    return;
  }

  const index = quill.getIndex(blot);
  const signatureValue = ReactQuill.Quill.import('formats/signatureOverlay').value(drag.node);
  quill.deleteText(index, 1, 'silent');
  quill.insertEmbed(index, 'signatureOverlay', signatureValue, 'user');
  onCommit(quill.root.innerHTML);
};

if (!Quill.imports['formats/signatureOverlay']) {
  Quill.register(SignatureOverlayBlot, true);
}
