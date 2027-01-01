using System;
using System.Collections.Generic;
using System.Linq;

namespace DB
{
    // Gives the same object each time it is asked for one. Everything else goes straight through.
    public class LoadingCollection<T> : IDatabaseCollection<T> where T : RaceLib.BaseObject, new()
    {
        private readonly IDatabaseCollection<T> original;
        private readonly Dictionary<Guid, T> loaded = new Dictionary<Guid, T>();

        public LoadingCollection(IDatabaseCollection<T> original)
        {
            this.original = original;
        }

        public T GetObject(Guid id)
        {
            if (!loaded.TryGetValue(id, out T found))
            {
                found = original.GetObject(id);
                loaded[id] = found;
            }
            return found;
        }

        public IEnumerable<T> GetObjects(IEnumerable<Guid> ids) { return ids.Select(GetObject); }
        public IEnumerable<T> All() { return original.All(); }
        public T GetCreateExternalObject(int id) { return original.GetCreateExternalObject(id); }
        public T GetCreateObject(Guid id) { return original.GetCreateObject(id); }
        public bool Insert(T obj) { return original.Insert(obj); }
        public bool Insert(IEnumerable<T> objs) { return original.Insert(objs); }
        public bool Update(T obj) { return original.Update(obj); }
        public bool Update(IEnumerable<T> objs) { return original.Update(objs); }
        public bool Upsert(T obj) { return original.Upsert(obj); }
        public bool Upsert(IEnumerable<T> objs) { return original.Upsert(objs); }
        public bool Delete(Guid id) { return original.Delete(id); }
        public bool Delete(T obj) { return original.Delete(obj); }
        public bool Delete(IEnumerable<T> objs) { return original.Delete(objs); }
    }
}
