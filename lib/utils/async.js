async function mapLimit(items, limit, mapper) {
  const safeLimit = Math.max(1, Number(limit) || 1);
  const array = Array.isArray(items) ? items : [];
  const out = new Array(array.length);
  let index = 0;

  async function worker() {
    while (true) {
      const current = index;
      index += 1;
      if (current >= array.length) return;
      out[current] = await mapper(array[current], current);
    }
  }

  const workers = [];
  for (let i = 0; i < Math.min(safeLimit, array.length); i += 1) {
    workers.push(worker());
  }

  await Promise.all(workers);
  return out;
}

module.exports = {
  mapLimit,
};
