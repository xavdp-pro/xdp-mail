export function isProofreader(id) {
  return typeof id==='string' && id.startsWith('proofbird-');
}

export function compatible(status,id) {
  return status?.available!==false && status?.models?.[id]?.blockedReason==='';
}

export function recommendations(status,language) {
  const proof='proofbird-'+language;
  const writer=status?.recommendedModelId;
  return {
    proof: compatible(status,proof) ? proof : null,
    writer: writer && !isProofreader(writer) && compatible(status,writer) ? writer : null,
  };
}

export function usableModel(status, preferred) {
  const available = (id) => {
    const info = status?.models?.[id];
    return !isProofreader(id) && info?.downloaded && compatible(status,id);
  };
  return [preferred, status?.recommendedModelId, ...Object.keys(status?.models || {})]
    .find(id => id && available(id)) || null;
}
