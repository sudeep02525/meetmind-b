function sendSuccess(res, statusCode, message, data = null) {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
}

function sendPaginated(res, message, items, meta, extra = {}) {
  return res.status(200).json({
    success: true,
    message,
    data: {
      items,
      meta,
      ...extra,
    },
  });
}

function buildPagination(query) {
  const page = Math.max(1, Number.parseInt(query?.page, 10) || 1);
  const rawLimit = Number.parseInt(query?.limit, 10) || 20;
  const limit = Math.min(100, Math.max(1, rawLimit));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

function buildMeta(page, limit, total) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return { page, limit, total, totalPages };
}

export {
  sendSuccess,
  sendPaginated,
  buildPagination,
  buildMeta,
};
export default {
  sendSuccess,
  sendPaginated,
  buildPagination,
  buildMeta,
};
