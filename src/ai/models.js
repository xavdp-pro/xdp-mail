export function isProofreader(id) {
  return typeof id==='string' && id.startsWith('proofbird-');
}

export function usableModel(status, preferred) {
  const available = (id) => {
    const info = status?.models?.[id];
    return !isProofreader(id) && info?.downloaded && info.blockedReason === '';
  };
  return [preferred, status?.recommendedModelId, ...Object.keys(status?.models || {})]
    .find(id => id && available(id)) || null;
}
