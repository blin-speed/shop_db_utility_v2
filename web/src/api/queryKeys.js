export const queryKeys = {
  authStatus: ['auth', 'status'],
  home: ['home'],
  syncStatus: ['sync', 'status'],
  clients: (q = '') => ['clients', q],
  client: (id) => ['client', Number(id)],
  orders: (filters = {}) => ['orders', filters],
  order: (id) => ['order', String(id)],
  garment: (id) => ['garment', Number(id)],
  garmentHistory: (id) => ['garment', Number(id), 'history'],
  measurementSets: (params = {}) => ['measurementSets', params],
  garmentTypes: ['garmentTypes'],
  deliveryCandidates: ['delivery', 'candidates'],
  deliveryClient: (clientId) => ['delivery', Number(clientId)],
  payments: (filters = {}) => ['payments', filters],
  statsOverview: (period) => ['stats', 'overview', period],
  statsDues: ['stats', 'dues'],
  changeLog: (entity) => ['advanced', 'changeLog', entity],
  dbSize: ['advanced', 'dbSize'],
  backups: ['advanced', 'backups'],
  neonStatus: ['advanced', 'neonStatus'],
  settings: ['settings'],
  patron: (token) => ['patron', token],
};

export function invalidatePrefixes(queryClient, prefixes) {
  return Promise.all(
    prefixes.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}
