using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using RaceLib;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;

namespace Webb.Api
{
    // /api/v1/settings-lists: settings that are lists of things, such as timers. Each item is read
    // and changed with the same rules as a settings group (AppSettings).
    public partial class RestApi
    {
        private void RegisterSettingsLists()
        {
            const string tag = "Settings";

            Get("settings-lists", tag, "List the settings that are lists", typeof(AppSettingsListInfo), r => App.SettingsLists.Select(Describe).ToList(),
                "Timers, sounds and so on, with the types an item can have and each type's fields.", array: true).Role = ApiRole.Admin;
            Get("settings-lists/{list}", tag, "Get a settings list", typeof(AppSettingsListItems), r => Items(SettingsList(r.Param("list")))).Role = ApiRole.Admin;
            Write("PUT", "settings-lists/{list}", tag, "Save a settings list", typeof(AppSettingsListItems), typeof(AppSettingsListItems), SaveList,
                "Send the whole list in order, with the `revision` you were given. `key` says which saved item each one is; leave it out for a new one. An item left out is removed. 409 when someone else saved meanwhile.");
            Get("settings-lists/{list}/available", tag, "Things on this PC that could be added", typeof(AppSettingsListItem), Available,
                "Such as cameras that are plugged in. Can take several seconds. Add one by saving the list with a new item whose `from` is the one given here.", array: true).Role = ApiRole.Admin;
            Write("POST", "settings-lists/{list}/choices", tag, "What an item's fields can be set to", typeof(AppSettingsListItem), typeof(object), r =>
            {
                AppSettingsList list = SettingsList(r.Param("list"));
                if (list.Choices == null)
                    return new Dictionary<string, object>();
                object item = Sent(list, list.Load(), r.BodyAs<AppSettingsListItem>());
                return Task.Run<object>(() => list.Choices(item));
            }, "By field name, for fields only the PC knows the choices for, such as video modes and serial ports. Can take several seconds.");
            Get("settings/{group}/choices", tag, "What a group's fields can be set to", typeof(object), r =>
            {
                AppSettingsGroup group = SettingsGroup(r.Param("group"));
                return group.Choices == null ? new Dictionary<string, object>() : (object)Task.Run<object>(() => group.Choices());
            }, "By field name, such as the voices on this PC.").Role = ApiRole.Admin;
            Write("POST", "settings-lists/{list}/test", tag, "Try an item without saving it", typeof(AppSettingsListItem), typeof(AppSettingsTestResult), TestItem,
                "For types with `canTest`, such as connecting to a RotorHazard. Takes as long as the connection does, up to 15 seconds.");
        }

        private AppSettingsList SettingsList(string name)
        {
            return App.SettingsLists.FirstOrDefault(l => Slug(l.Name) == Slug(name))
                ?? throw ApiException.NotFound("settings list '" + name + "' (see GET /settings-lists)");
        }

        private static AppSettingsGroup AsGroup(object item, Type type = null)
        {
            return new AppSettingsGroup { Name = (type ?? item.GetType()).Name, Type = type ?? item.GetType(), Load = () => item, Save = o => { } };
        }

        private static AppSettingsListInfo Describe(AppSettingsList list)
        {
            return new AppSettingsListInfo
            {
                Name = list.Name,
                Summary = list.Summary,
                CanAdd = list.CanAdd,
                AddsFromAvailable = list.Available != null,
                NeedsRestart = list.NeedsRestart,
                LockedWhileRacing = list.LockedWhileRacing,
                Types = list.Types.Select(t =>
                {
                    AppSettingsGroup group = AsGroup(Activator.CreateInstance(t.Type));
                    return new AppSettingsListTypeInfo { Name = t.Type.Name, Label = t.Label, CanTest = t.CanTest, Fields = AppSettings.Describe(group).Fields, Defaults = AppSettings.Get(group) };
                }).ToList(),
            };
        }

        private static AppSettingsListItems Items(AppSettingsList list)
        {
            List<object> loaded = list.Load();
            return new AppSettingsListItems
            {
                Revision = Revision(loaded),
                Items = loaded.Select((item, i) => new AppSettingsListItem { Key = i, Type = item.GetType().Name, Title = list.Title?.Invoke(item) ?? list.Types.FirstOrDefault(t => t.Type == item.GetType())?.Label ?? item.GetType().Name, Values = AppSettings.Get(AsGroup(item)) }).ToList(),
            };
        }

        private static readonly byte[] revisionKey = RandomNumberGenerator.GetBytes(32);

        // Covers secrets too. Keyed, so nobody can test guesses of a secret against it.
        private static string Revision(List<object> items)
        {
            string all = string.Join("\n", items.Select(i => i.GetType().Name + JsonConvert.SerializeObject(i)));
            return Convert.ToHexString(HMACSHA256.HashData(revisionKey, Encoding.UTF8.GetBytes(all))).Substring(0, 16).ToLowerInvariant();
        }

        // What was last offered, so an item can be added by the name it was given. Changes with each look.
        private Dictionary<string, object> offered = new Dictionary<string, object>();

        private object Available(ApiRequest r)
        {
            AppSettingsList list = SettingsList(r.Param("list"));
            if (list.Available == null)
                throw ApiException.BadRequest("new " + list.Name + " start from a type (see GET /settings-lists)");
            return Task.Run<object>(() =>
            {
                Dictionary<string, object> found = new Dictionary<string, object>();
                List<AppSettingsListItem> items = new List<AppSettingsListItem>();
                foreach (AppSettingsAvailable available in list.Available())
                {
                    string id = Guid.NewGuid().ToString("N");
                    found.Add(id, available.Item);
                    items.Add(new AppSettingsListItem { From = id, Type = available.Item.GetType().Name, Title = available.Label, Values = AppSettings.Get(AsGroup(available.Item)) });
                }
                offered = found;
                return items;
            });
        }

        // The saved, offered or new item someone means, with their changes. Checks the key.
        private object Sent(AppSettingsList list, List<object> saved, AppSettingsListItem sent)
        {
            if (sent.Key.HasValue && (sent.Key < 0 || sent.Key >= saved.Count))
                throw ApiException.BadRequest("no item with key " + sent.Key);
            object item = sent.Key.HasValue ? saved[sent.Key.Value] : null;
            if (item == null && list.Available != null && (string.IsNullOrEmpty(sent.From) || !offered.TryGetValue(sent.From, out item)))
                throw ApiException.BadRequest("'from' must be one from GET /settings-lists/" + list.Name + "/available; look again");
            // A copy, so a refused save doesn't change what's offered.
            if (!sent.Key.HasValue && item != null)
                item = JsonConvert.DeserializeObject(JsonConvert.SerializeObject(item), item.GetType());
            return Fill(list, sent, item);
        }

        private object SaveList(ApiRequest r)
        {
            AppSettingsList list = SettingsList(r.Param("list"));
            RefuseWhileRacing(list.LockedWhileRacing);
            AppSettingsListItems body = r.BodyAs<AppSettingsListItems>();
            if (body.Items == null)
                throw ApiException.BadRequest("'items' is required");

            List<object> saved = list.Load();
            if (body.Revision != Revision(saved))
                throw ApiException.Conflict("these settings were changed somewhere else; load them again");

            int[] keys = body.Items.Where(i => i.Key.HasValue).Select(i => i.Key.Value).ToArray();
            if (keys.Any(k => k < 0 || k >= saved.Count) || keys.Distinct().Count() != keys.Length)
                throw ApiException.BadRequest("each 'key' must be one from GET, used once");
            if (!list.CanAdd && keys.Length != saved.Count)
                throw ApiException.BadRequest("items can't be added to or removed from " + list.Name);

            List<object> items = body.Items.Select(i => Sent(list, saved, i)).ToList();
            if (!list.CanAdd && items.Count != saved.Count)
                throw ApiException.BadRequest("items can't be added to or removed from " + list.Name);
            list.Save(items);
            Log("settings list " + list.Name + " saved, " + items.Count + " items");
            return Items(list);
        }

        private static object Fill(AppSettingsList list, AppSettingsListItem sent, object item)
        {
            if (item == null)
            {
                AppSettingsListType type = list.Types.FirstOrDefault(t => t.Type.Name.Equals(sent.Type, StringComparison.OrdinalIgnoreCase));
                if (type == null)
                    throw ApiException.BadRequest("'" + sent.Type + "' isn't a type of " + list.Name + ": " + string.Join(", ", list.Types.Select(t => t.Type.Name)));
                item = Activator.CreateInstance(type.Type);
            }
            AppSettings.Set(AsGroup(item), sent.Values);
            return item;
        }

        private object TestItem(ApiRequest r)
        {
            AppSettingsList list = SettingsList(r.Param("list"));
            RefuseWhileRacing(true);
            AppSettingsListItem body = r.BodyAs<AppSettingsListItem>();
            object item = Sent(list, list.Load(), body);
            if (list.Test == null || !list.Types.Any(t => t.Type == item.GetType() && t.CanTest))
                throw ApiException.BadRequest("a " + item.GetType().Name + " can't be tested");
            return Task.Run<object>(() =>
            {
                string problem = list.Test(item);
                return new AppSettingsTestResult { Ok = problem == null, Problem = problem };
            });
        }

        private void RefuseWhileRacing(bool locked)
        {
            if (locked && (RaceManager.RaceRunning || RaceManager.PreRaceStartDelay))
                throw ApiException.Conflict(eventManager?.Training.Active == true ? "pause training to change this" : "this can't be changed while a race is running");
        }
    }
}
