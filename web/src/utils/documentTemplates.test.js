import { sortDocumentTemplatesByName } from './documentTemplates';

describe('document template ordering', () => {
  test('sorts template names in ascending alphabetical order', () => {
    expect(sortDocumentTemplatesByName([
      { name: 'Zeta Notice' },
      { name: 'alpha notice' },
      { name: 'Beta Notice' }
    ])).toEqual([
      { name: 'alpha notice' },
      { name: 'Beta Notice' },
      { name: 'Zeta Notice' }
    ]);
  });

  test('does not mutate the original template list', () => {
    const templates = [{ name: 'Zulu' }, { name: 'Alpha' }];

    sortDocumentTemplatesByName(templates);

    expect(templates).toEqual([{ name: 'Zulu' }, { name: 'Alpha' }]);
  });
});
