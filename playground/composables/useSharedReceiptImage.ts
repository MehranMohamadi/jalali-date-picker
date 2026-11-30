const receiptImage = shallowRef<Blob | null>(null)

export function useSharedReceiptImage() {
  return receiptImage
}
