import { Node, mergeAttributes } from "@tiptap/core";

/** Minimal block node for uploaded video files: renders `<video controls src>`.
 *  (YouTube links are handled separately by @tiptap/extension-youtube.) */
const Video = Node.create({
  name: "video",
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: null },
      // Set while an upload is in flight; drives the placeholder styling and lets
      // us find the node to swap in the real URL. Never persisted (parseHTML null)
      // and only emits `data-uploading` for CSS while active.
      uploadId: {
        default: null,
        renderHTML: (attrs) => (attrs.uploadId ? { "data-uploading": "true" } : {}),
        parseHTML: () => null,
      },
    };
  },

  parseHTML() {
    return [{ tag: "video[src]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "video",
      mergeAttributes(HTMLAttributes, {
        controls: "true",
        playsinline: "true",
        preload: "metadata",
      }),
    ];
  },
});

export default Video;
