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

            List<object> items = body.Items.Select(i => Fill(list, i, i.Key.HasValue ? saved[i.Key.Value] : null)).ToList();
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
            List<object> saved = list.Load();
            if (body.Key.HasValue && (body.Key < 0 || body.Key >= saved.Count))
                throw ApiException.BadRequest("no item with key " + body.Key);
            object item = Fill(list, body, body.Key.HasValue ? saved[body.Key.Value] : null);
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
                throw ApiException.Conflict("this can't be changed while a race is running");
        }
    }
}
