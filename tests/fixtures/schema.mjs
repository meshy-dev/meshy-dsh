// What `meshy schema --format json` prints (meshy-cli 1.0.1, built-in catalog), trimmed to the
// fields the plugin reads: which API commands exist, their method and whether they may spend credits.
export const SCHEMA = {
  "schema_version": "meshy.cli/v2",
  "command": "schema",
  "ok": true,
  "result": {
    "commands": [
      {
        "command": "animations.create",
        "usage": "meshy animations create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "animations.library.list",
        "usage": "meshy animations library list",
        "method": "GET"
      },
      {
        "command": "balance.get",
        "usage": "meshy balance get",
        "method": "GET"
      },
      {
        "command": "convert.create",
        "usage": "meshy convert create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "image-to-3d.create",
        "usage": "meshy image-to-3d create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "image-to-image.create",
        "usage": "meshy image-to-image create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "model-edit.create",
        "usage": "meshy model-edit create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "multi-image-to-3d.create",
        "usage": "meshy multi-image-to-3d create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "print.analyze.create",
        "usage": "meshy print analyze create",
        "method": "POST",
        "billing": "none"
      },
      {
        "command": "print.multi-color.create",
        "usage": "meshy print multi-color create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "print.repair.create",
        "usage": "meshy print repair create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "print.split.create",
        "usage": "meshy print split create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "relief.create",
        "usage": "meshy relief create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "remesh.create",
        "usage": "meshy remesh create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "resize.create",
        "usage": "meshy resize create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "retexture.create",
        "usage": "meshy retexture create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "rigging.check.create",
        "usage": "meshy rigging check create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "rigging.create",
        "usage": "meshy rigging create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "tasks.delete",
        "usage": "meshy tasks delete <id>",
        "method": "DELETE"
      },
      {
        "command": "tasks.get",
        "usage": "meshy tasks get <id>",
        "method": "GET"
      },
      {
        "command": "tasks.list",
        "usage": "meshy tasks list",
        "method": "GET"
      },
      {
        "command": "tasks.stream",
        "usage": "meshy tasks stream <id>",
        "method": "GET"
      },
      {
        "command": "text-to-3d.create",
        "usage": "meshy text-to-3d create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "text-to-image.create",
        "usage": "meshy text-to-image create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "text-to-motion.create",
        "usage": "meshy text-to-motion create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "usage.tasks.list",
        "usage": "meshy usage tasks list",
        "method": "GET"
      },
      {
        "command": "uv-unwrap.create",
        "usage": "meshy uv-unwrap create",
        "method": "POST",
        "billing": "may-charge"
      },
      {
        "command": "video-to-motion.create",
        "usage": "meshy video-to-motion create",
        "method": "POST",
        "billing": "may-charge"
      }
    ]
  },
  "error": null
};

/** A stand-in CLI that answers `schema` with SCHEMA and every other command with `handler`. */
export function withSchema(handler) {
  return async (args, opts) => (args[0] === "schema" && args.length === 1 ? SCHEMA : handler(args, opts));
}
