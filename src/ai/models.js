export function usableModel(status, preferred) {
  const available = (id) => {
    const info = status?.models?.[id];
    return id !== 'proofbird-fr' && info?.downloaded && info.blockedReason === '';
  };
  return [preferred, status?.recommendedModelId, ...Object.keys(status?.models || {})]
    .find(id => id && available(id)) || null;
}
