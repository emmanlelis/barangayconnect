import ReactQuill from 'react-quill';
import {
  finishSignatureOverlayDrag,
  moveSignatureOverlayDrag,
  startSignatureOverlayDrag
} from './signatureOverlay';

describe('signature overlay blot', () => {
  test('keeps the signature outside text flow and stores its image and position', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const quill = new ReactQuill.Quill(container);

    quill.setText('Chairman signature');
    quill.insertEmbed(0, 'signatureOverlay', {
      imageUrl: 'http://localhost:5000/uploads/signature.png',
      left: 84,
      top: 136,
      width: 220
    });

    const overlay = container.querySelector('.document-signature-overlay');
    expect(overlay.style.position).toBe('absolute');
    expect(overlay.style.left).toBe('84px');
    expect(overlay.style.top).toBe('136px');
    expect(quill.getText()).toBe('Chairman signature\n');

    const SignatureOverlayBlot = ReactQuill.Quill.import('formats/signatureOverlay');
    expect(SignatureOverlayBlot.value(overlay)).toEqual({
      imageUrl: 'http://localhost:5000/uploads/signature.png',
      left: 84,
      top: 136,
      width: 220
    });
    expect(quill.getText()).toBe('Chairman signature\n');
    container.remove();
  });

  test('preserves a saved signature overlay when loading template HTML', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const quill = new ReactQuill.Quill(container);
    quill.clipboard.dangerouslyPasteHTML(
      '<p>Issued by:</p><span class="document-signature-overlay" data-image-url="/uploads/signature.png" data-left="24" data-top="48" data-width="180" style="position: absolute; left: 24px; top: 48px; width: 180px;"><img src="/uploads/signature.png" alt="Saved signature"></span>'
    );

    const overlay = container.querySelector('.document-signature-overlay');
    const SignatureOverlayBlot = ReactQuill.Quill.import('formats/signatureOverlay');
    expect(overlay).not.toBeNull();
    expect(SignatureOverlayBlot.value(overlay)).toEqual({
      imageUrl: '/uploads/signature.png',
      left: 24,
      top: 48,
      width: 180
    });
    container.remove();
  });

  test('allows repositioning a signature in the generated document editor', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const quill = new ReactQuill.Quill(container);
    quill.setText('Chairman signature');
    quill.insertEmbed(0, 'signatureOverlay', {
      imageUrl: 'http://localhost:5000/uploads/signature.png',
      left: 30,
      top: 40,
      width: 220
    });
    jest.spyOn(quill.root, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 200
    });

    const overlay = container.querySelector('.document-signature-overlay');
    const wrapper = document.createElement('div');
    wrapper.setPointerCapture = jest.fn();
    const editorRef = { current: { getEditor: () => quill } };
    const dragRef = { current: null };
    const onCommit = jest.fn();
    const pointerDownEvent = {
      target: overlay,
      currentTarget: wrapper,
      pointerId: 1,
      clientX: 140,
      clientY: 245,
      preventDefault: jest.fn(),
      stopPropagation: jest.fn()
    };

    startSignatureOverlayDrag(pointerDownEvent, editorRef, dragRef);
    moveSignatureOverlayDrag({
      pointerId: 1,
      clientX: 260,
      clientY: 360,
      preventDefault: jest.fn()
    }, editorRef, dragRef);
    finishSignatureOverlayDrag({ pointerId: 1 }, editorRef, dragRef, onCommit);

    const updatedOverlay = container.querySelector('.document-signature-overlay');
    expect(updatedOverlay.style.left).toBe('150px');
    expect(updatedOverlay.style.top).toBe('155px');
    expect(onCommit).toHaveBeenCalledWith(quill.root.innerHTML);
    container.remove();
  });

  test('allows the summon signature to move into the page margin', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const quill = new ReactQuill.Quill(container);
    quill.insertEmbed(0, 'signatureOverlay', {
      imageUrl: 'http://localhost:5000/uploads/signature.png',
      left: 30,
      top: 40,
      width: 220
    });
    jest.spyOn(quill.root, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 200
    });

    const overlay = container.querySelector('.document-signature-overlay');
    const wrapper = document.createElement('div');
    wrapper.setPointerCapture = jest.fn();
    const editorRef = { current: { getEditor: () => quill } };
    const dragRef = { current: null };
    startSignatureOverlayDrag({
      target: overlay,
      currentTarget: wrapper,
      pointerId: 1,
      clientX: 140,
      clientY: 245,
      preventDefault: jest.fn(),
      stopPropagation: jest.fn()
    }, editorRef, dragRef, -32);
    moveSignatureOverlayDrag({
      pointerId: 1,
      clientX: 70,
      clientY: 245,
      preventDefault: jest.fn()
    }, editorRef, dragRef);

    expect(overlay.style.left).toBe('-32px');

    finishSignatureOverlayDrag({ pointerId: 1 }, editorRef, dragRef, jest.fn());
    const updatedOverlay = container.querySelector('.document-signature-overlay');
    startSignatureOverlayDrag({
      target: updatedOverlay,
      currentTarget: wrapper,
      pointerId: 2,
      clientX: 80,
      clientY: 245,
      preventDefault: jest.fn(),
      stopPropagation: jest.fn()
    }, editorRef, dragRef);
    moveSignatureOverlayDrag({
      pointerId: 2,
      clientX: 70,
      clientY: 245,
      preventDefault: jest.fn()
    }, editorRef, dragRef);

    expect(updatedOverlay.style.left).toBe('0px');
    container.remove();
  });
});
