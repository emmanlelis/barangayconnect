export const sortDocumentTemplatesByName = (templates = []) => (
  [...templates].sort((left, right) => (
    String(left?.name || '').localeCompare(String(right?.name || ''), undefined, {
      sensitivity: 'base'
    })
  ))
);
