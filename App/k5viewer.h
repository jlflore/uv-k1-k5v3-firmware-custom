/* Copyright 2024 Armel F4HWN
 * https://github.com/armel
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 *     Unless required by applicable law or agreed to in writing, software
 *     distributed under the License is distributed on an "AS IS" BASIS,
 *     WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *     See the License for the specific language governing permissions and
 *     limitations under the License.
 */

#ifndef K5VIEWER_H
#define K5VIEWER_H

#include <stdbool.h>
#include <stdint.h>

void K5VIEWER_Update(bool force);
void K5VIEWER_SendBlock(const uint8_t *data, uint8_t len);   // trame déjà complète, en un seul envoi (r39)
void K5VIEWER_ParseInput(void);
bool K5VIEWER_HasPendingStateChange(void);
bool K5VIEWER_SetGps(int32_t lat_cas, int32_t lon_cas);
bool K5VIEWER_GetGps(int32_t *lat_cas, int32_t *lon_cas);
// K1 Remote : réponse à une commande directe (trame AA 55 09 len… 0A)
void K5VIEWER_ForceFullFrame(void);
void K5VIEWER_SendReply(const uint8_t *data, uint8_t len);

#endif
