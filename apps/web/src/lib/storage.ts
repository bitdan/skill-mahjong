let database: Promise<IDBDatabase> | undefined

function connectDatabase(): Promise<IDBDatabase> {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('skill-mahjong', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('local')
      request.onsuccess = () => {
        const connection = request.result
        connection.onversionchange = () => {
          connection.close()
          database = undefined
        }
        resolve(connection)
      }
      request.onerror = () => reject(request.error)
    }).catch((error: unknown) => {
      database = undefined
      throw error
    })
  }
  return database
}

export async function readLocal<T>(key: string): Promise<T | undefined> {
  const connection = await connectDatabase()
  return new Promise((resolve, reject) => {
    const request = connection.transaction('local').objectStore('local').get(key)
    request.onsuccess = () => resolve(request.result as T | undefined)
    request.onerror = () => reject(request.error)
  })
}

export async function writeLocal(key: string, value: unknown): Promise<void> {
  const connection = await connectDatabase()
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction('local', 'readwrite')
    transaction.objectStore('local').put(value, key)
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
}
