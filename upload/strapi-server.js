'use strict';

const { UnauthorizedError, ForbiddenError } = require('@strapi/utils').errors;

module.exports = (plugin) => {

  const origUploadFactory = plugin.services.upload;

  plugin.services.upload = (args) => {
    const service = origUploadFactory(args);

    const origUpload = service.upload.bind(service);
    service.upload = async (payload = {}, opts = {}) => {

      const ctx = strapi.requestContext.get();
      const user = ctx?.state?.user;

      const res = await origUpload(payload, opts);

      if (!user) return res;

      const list = Array.isArray(res) ? res : [res];
      await Promise.all(
        list.map((file) =>
          strapi
          .documents('plugin::upload.file')
          .update({
            documentId: file.documentId,
            data: { owner: { connect: [user.documentId] } },
          })
          .catch(() => null)
        )
      );

      return res;
    };

    return service;
  };


  const origFactory = plugin.controllers['content-api'];


  plugin.controllers['content-api'] = (args) => {
    const ca = origFactory(args);

    ca.find = async (ctx) => {
      const user = ctx.state.user;

      let filters;
      if (!user) {
        filters = {
          owner: null,
        };
      } else {
        filters = {
          $or: [
            { owner: { documentId: user.documentId } },
            { owner: null },
          ],
        };
      }


      return await strapi.entityService.findMany('plugin::upload.file', {
        filters: { ...(ctx.query.filters || {}), ...filters },
        populate: ['owner'],
      });
    };

    ca.findOne = async (ctx) => {
      const user = ctx.state.user;

      const file = await strapi.entityService.findOne('plugin::upload.file', ctx.params.id, {
        populate: ['owner'],
      });

      if (
        !file ||
        (file.owner && file.owner.documentId !== user?.documentId)
      ) {
        throw new ForbiddenError('Forbidden');
      }

      return file;
    };

    const origDestroy = ca.destroy?.bind(ca);
    if (origDestroy) {
      ca.destroy = async (ctx) => {
        const user = ctx.state.user;
        if (!user) throw new UnauthorizedError('Auth required');

        const file = await strapi.entityService.findOne('plugin::upload.file', ctx.params.id, {
          populate: ['owner'],
        });
        if (!file || file.owner?.documentId !== user.documentId) {
          throw new ForbiddenError('Forbidden');
        }

        return origDestroy(ctx);
      };
    }

    return ca;
  };

  return plugin;
};
