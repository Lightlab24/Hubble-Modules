/**
 * Where projects are kept. A module may declare 64 documents and Cyanview used 60 before projects, so the projects
 * that aren't open are packed into three documents, each project compressed, with a fourth listing them. The open
 * project is the plan itself, as it always was.
 */
export const PROJECT_INDEX = 'projects';
export const PROJECT_STORES = ['projects-1', 'projects-2', 'projects-3'] as const;
export function projectDocumentDefinitions() {
  return [
    { id: PROJECT_INDEX, label: 'Cyanview projects', version: 1, defaultValue: { formatVersion: 1, real: [], simulated: [] } },
    ...PROJECT_STORES.map(id => ({ id, label: 'Cyanview projects that aren’t open', version: 1, defaultValue: {} })),
  ];
}
