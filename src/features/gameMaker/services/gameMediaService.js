import { validateUploadFile } from "../../../utils/mediaUtils";
import { uploadMediaToR2, importImageUrlToR2 } from "../../../utils/mediaUploadService";

export async function importQuestionImage(url, suggestedName) {
  const media = await importImageUrlToR2(url, { category: "task-media", suggestedName });
  if (!media.url || !media.key) throw new Error("Image import did not return a file reference.");
  return { url: media.url, key: media.key, alt: "" };
}

export async function uploadQuestionImage(file) {
  const result = validateUploadFile(file, { allowDocs: false });
  if (!result.valid) throw new Error(result.error);
  const { key, url } = await uploadMediaToR2(file, { category: "task-media" });
  if (!url || !key) throw new Error("Image upload did not return a file reference.");
  return { key, url, alt: "" };
}
