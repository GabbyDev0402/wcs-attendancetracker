import SmartMediaPicker from "../../../components/SmartMediaPicker";
import { Trash2 } from "lucide-react";

export default function QuestionImagePicker({ image, upload, uploading, change, label = "Question" }) {
  return (
    <div className={image || label === "Question" ? "space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-950/60" : ""}>
      {image && <>
        <img className="mx-auto max-h-52 object-contain" src={image.url} alt={image.alt} />
        <input aria-label={label + " image description"} placeholder="Describe the image for students" value={image.alt} maxLength={240}
          onChange={(e) => change({ image: { ...image, alt: e.target.value } })}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" />
      </>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {label === "Question" && <span className="text-xs text-slate-600 dark:text-slate-400">{image ? "Replace image" : "Image · Search Wikimedia, upload or paste"}</span>}
        <div className="flex items-center gap-2">
          <SmartMediaPicker variant="mini" uploadLabel={label + " image"} allowCamera={false}
            isBusy={uploading} onFilesSelected={([file]) => upload(file)}
            onImageUrlSelected={(url, name) => upload(url, name)} />
          {image && <button className="p-2 text-red-500" aria-label="Remove image" onClick={() => change({ image: null })}><Trash2 className="size-4" /></button>}
        </div>
      </div>
    </div>
  );
}
