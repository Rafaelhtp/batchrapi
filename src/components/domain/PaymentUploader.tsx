import React, { useRef, useState } from 'react';
import { Upload, CheckCircle2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { uploadImageFile } from '../../lib/api';
import { Button } from '../ui/primitives';
import { FoodImage } from './FoodImage';

export function PaymentUploader({
  value,
  onChange,
  label = 'Unggah Bukti Transfer',
  helperText = 'Format PNG, JPG, atau WEBP maksimal 4 MB.',
}: {
  value: string;
  onChange: (url: string) => void;
  label?: string;
  helperText?: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImageFile(file);
      onChange(url);
      toast.success('Bukti transfer berhasil diunggah.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengunggah gambar.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-stone-700">{label}</div>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleFileChange}
        className="sr-only"
        id="payment-proof-input"
      />

      {value ? (
        <div className="border border-stone-200 rounded-xl p-3 bg-stone-50 flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <FoodImage
            src={value}
            alt="Pratinjau bukti transfer"
            className="w-24 h-24 rounded-lg border border-stone-200 shrink-0"
          />
          <div className="flex-1 min-w-0 space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Bukti transfer siap dikirim</span>
            </div>
            <p className="text-xs text-stone-500 truncate">{value}</p>
            <div className="flex items-center gap-2 pt-1">
              <Button
                size="sm"
                variant="outline"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
              >
                Ganti Foto
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={uploading}
                onClick={() => onChange('')}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="w-full border border-dashed border-stone-300 hover:border-[#0EA5E9] hover:bg-sky-50/40 rounded-xl p-5 flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
        >
          <Upload className="w-5 h-5 text-stone-500" />
          <span className="text-sm font-semibold text-stone-800">
            {uploading ? 'Mengunggah gambar...' : 'Pilih Foto Bukti Transfer'}
          </span>
          <span className="text-xs text-stone-500">{helperText}</span>
        </button>
      )}
    </div>
  );
}
