define(['baseView', 'loading', 'listView', 'layoutManager', 'confirm', 'responseHelper', 'dialogHelper', 'emby-input', 'emby-select', 'emby-button', 'emby-dialogclosebutton', 'emby-scroller', 'emby-itemscontainer', 'formDialogStyle'], function (BaseView, loading, listView, layoutManager, confirm, responseHelper, dialogHelper) {
    'use strict';

    var pluginId = 'c333f63b-83e9-48d2-8b9a-c5aba546fb1e';

    function getStreamDialogHtml() {
        return [
            '<div class="formDialogHeader">',
            '    <button type="button" is="emby-dialogclosebutton"></button>',
            '    <h3 class="formDialogHeaderTitle">New IPTV Stream</h3>',
            '</div>',
            '<div is="emby-scroller" data-horizontal="false" data-focusscroll="true" class="formDialogContent">',
            '    <div class="scrollSlider">',
            '        <form class="streamForm dialogContentInner dialog-content-centered padded-left padded-right padded-top fieldsets">',
            '            <fieldset>',
            '                <div class="fieldset-fields">',
            '                    <div class="inputContainer fieldset-field">',
            '                        <input is="emby-input" label="Name:" class="Name autofocus" type="text" required />',
            '                    </div>',
            '                    <div class="inputContainer fieldset-field">',
            '                        <input is="emby-input" label="Url:" class="URL" type="url" required />',
            '                    </div>',
            '                    <div class="inputContainer fieldset-field">',
            '                        <input is="emby-input" label="Image url:" class="Image" type="text" />',
            '                    </div>',
            '                    <div class="selectContainer fieldset-field">',
            '                        <select is="emby-select" label="Protocol:" class="Type">',
            '                            <option value="Http">Http</option>',
            '                            <option value="File">File</option>',
            '                            <option value="Rtmp">Rtmp</option>',
            '                            <option value="Rtsp">Rtsp</option>',
            '                        </select>',
            '                    </div>',
            '                </div>',
            '            </fieldset>',
            '            <div class="formDialogFooter fieldsets-item">',
            '                <button is="emby-button" type="submit" class="raised btnSubmit block formDialogFooterItem button-submit"><span>Add</span></button>',
            '            </div>',
            '        </form>',
            '    </div>',
            '</div>'
        ].join('\n');
    }

    function createStreamItem(instance, bookmark, id) {
        return {
            Type: 'GenericListItem',
            Name: bookmark.Name,
            Id: id || 'iptv-stream-' + instance.nextStreamId++,
            Icon: 'live_tv',
            CanDelete: true,
            DeleteType: 'remove',
            OriginalItem: bookmark
        };
    }

    function matchBookmarks(first, second) {
        return first.Name === second.Name &&
            first.Path === second.Path &&
            first.Image === second.Image &&
            first.Protocol === second.Protocol &&
            first.UserId === second.UserId;
    }

    function getCurrentStreamItems(instance, bookmarks) {
        var previous = instance.streams.slice();
        return (bookmarks || []).map(function (bookmark) {
            var index = previous.findIndex(function (item) {
                return matchBookmarks(item.OriginalItem, bookmark);
            });
            var id = index === -1 ? null : previous.splice(index, 1)[0].Id;
            return createStreamItem(instance, bookmark, id);
        });
    }

    function getStreamItems() {
        return Promise.resolve({
            Items: this.streams,
            TotalRecordCount: this.streams.length
        });
    }

    function getStreamListOptions() {
        return {
            renderer: listView,
            options: {
                defaultBackground: false,
                roundImage: true,
                moreButton: false,
                action: layoutManager.tv ? 'menu' : 'none',
                buttonCommands: ['delete'],
                image: false,
                fields: ['Name'],
                draggable: false,
                textLinks: false,
                playQueueIndicator: false,
                commandActions: {
                    deleteItems: this.deleteStreams.bind(this)
                }
            }
        };
    }

    function View(view, params) {
        BaseView.apply(this, arguments);

        this.streams = [];
        this.nextStreamId = 1;
        this.streamProtocol = 'Http';
        this.pendingStreamUpdate = Promise.resolve();
        this.streamList = view.querySelector('.streamList');
        this.streamList.fetchData = getStreamItems.bind(this);
        this.streamList.getListOptions = getStreamListOptions.bind(this);

        var instance = this;
        view.querySelector('.btnAdd').addEventListener('click', function () {
            instance.addStreamPopup().catch(responseHelper.handleErrorResponse).catch(function () {});
        });
    }

    Object.assign(View.prototype, BaseView.prototype);

    View.prototype.addStreamPopup = function () {
        var instance = this;
        var dlg = dialogHelper.createDialog({
            removeOnClose: true,
            scrollY: false,
            size: layoutManager.tv ? 'fullscreen' : 'small'
        });
        dlg.classList.add('formDialog');
        dlg.innerHTML = getStreamDialogHtml();

        var form = dlg.querySelector('.streamForm');
        var selectProtocol = form.querySelector('.Type');
        selectProtocol.value = instance.streamProtocol;
        selectProtocol.addEventListener('change', function () {
            instance.streamProtocol = selectProtocol.value;
        });

        var saving = false;
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            if (saving) {
                return;
            }

            saving = true;
            instance.saveStream({
                Name: form.querySelector('.Name').value,
                Path: form.querySelector('.URL').value,
                Image: form.querySelector('.Image').value,
                Protocol: selectProtocol.value,
                UserId: ApiClient.getCurrentUserId()
            }).then(function () {
                dialogHelper.close(dlg);
            }, function () {
                saving = false;
            });
        });

        return dialogHelper.open(dlg);
    };

    View.prototype.saveStream = function (stream) {
        var instance = this;
        return this.saveStreamChanges(function (items) {
            var found = false;
            var updated = items.map(function (item) {
                if (item.Name === stream.Name) {
                    found = true;
                    return createStreamItem(instance, Object.assign({}, item.OriginalItem, stream), item.Id);
                }
                return item;
            });
            if (!found) {
                updated.push(createStreamItem(instance, stream));
            }
            return updated;
        }).then(function () {
            instance.streamList.notifyRefreshNeeded(true);
        });
    };

    View.prototype.deleteStreams = function (options) {
        var instance = this;
        var ids = options.items.map(function (item) {
            return item.Id;
        });

        return confirm({
            title: 'Delete Bookmark',
            text: 'Are you sure you wish to delete the selected bookmark(s)?'
        }).then(function () {
            return instance.saveStreamChanges(function (items) {
                var remaining = items.filter(function (item) {
                    return ids.indexOf(item.Id) === -1;
                });
                return remaining.length === items.length ? items : remaining;
            });
        }, function () {
            return { refreshItems: false };
        });
    };

    View.prototype.saveStreamChanges = function (updateStreams) {
        var instance = this;
        var operation = this.pendingStreamUpdate.then(function () {
            loading.show();
            return ApiClient.getPluginConfiguration(pluginId).then(function (config) {
                var current = getCurrentStreamItems(instance, config.Bookmarks);
                var streams = updateStreams(current);
                if (streams === current) {
                    instance.streams = current;
                    loading.hide();
                    return;
                }

                config.Bookmarks = streams.map(function (item) {
                    return item.OriginalItem;
                });
                return ApiClient.updatePluginConfiguration(pluginId, config).then(function (result) {
                    instance.streams = streams;
                    return responseHelper.handleConfigurationSavedResponse(result);
                });
            }).catch(responseHelper.handleErrorResponse);
        });

        this.pendingStreamUpdate = operation.catch(function () {});
        return operation;
    };

    View.prototype.onResume = function (options) {
        BaseView.prototype.onResume.apply(this, arguments);

        var instance = this;
        var operation = this.pendingStreamUpdate.then(function () {
            loading.show();
            return ApiClient.getPluginConfiguration(pluginId);
        }).then(function (config) {
            instance.streams = getCurrentStreamItems(instance, config.Bookmarks);
            return instance.streamList.waitForCustomElementUpgrade().then(function () {
                return instance.streamList.resume({ refresh: true });
            });
        }).then(function () {
            loading.hide();
        }, responseHelper.handleErrorResponse);

        this.pendingStreamUpdate = operation.catch(function () {});
        return operation;
    };

    return View;
});
