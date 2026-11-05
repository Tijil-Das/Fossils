##### **GROUP DESCRIPTION:**



**resource types:** yt url, cw, normal resource



**resource's data:** id(10 character UUID), drive address(40 charactered string), metadata(name(70 characters), type(one character), created at timestamp, creator's user\_id, to which part of syllabus).



**admin:** highest overall score(average of on help score, study hrs, doubts resolved). if data of none is present, the creator is the admin. if anyone is sharing their data, then the others who don't share won't be admin, even if the are the creators.



**admin powers:** delete any content, can decide if others can add or remove members to group or not, can decide if others can change group's name and dp, can delete, edit, create any group syllabus related things, can delete other's notices, can delete other's doubts.





###### **will show these:**

group name with dp

members(as a ranked leaderboard)

notices

live rooms(if any)

each member's today's plan what they achieved last

syllabus

resources

tagged to each resource their doubts asked and their answers

recent activities





###### **user can do these:**

change group name(adm per)

change group dp(adm per)

share a resource

add notices

edit group syllabus

ask dbts

answer dbts



\------------------------------------------------------------------------------



#### **CHANNEL DESCRIPTION:**



**resource types:** yt url, cw, normal resource



**resource's data:** id(10 character UUID), drive address(40 charactered string), metadata(name(70 characters), type(octal number), created at timestamp, creator's user\_id, size in bytes).





###### **will show these:**

user name with his dp

notices

other is in a live room or not

each member's today's plan what they achieved last

resources

tagged to each resource their doubts asked and their answers

recent activities



\------------------------------------------------------------------------------



#### **THINGS USED:**



A: 1 Turso DB #Group data: syllabus, admin, settings





B: 3 sharded Turso DBs #group \& personal rows





C: 1 Turso DB #User sharing datas: store overall score(average of help score, study hrs, doubts resolved)





D: Supabase acc B for the DB for accepting new channel or group requests with this own guy





E: 1 Turso DB #Managing doubts and notices



\------------------------------------------------------------------------------



#### **WORKING:**



**maintain a value for the when was the last internet was available in UTC time**

**all times are to be in UTC only corrected to the local timezone(the user's wall clock)**





1. maintain a clean list of all the total unique user\_ids in the networking section



2\. **JOINING A MEMBER TO GROUP:** give the option in a group to make someone, except the admin, to join someone else(after live fetching the permission to that group). if someone is added to a group,  add their user\_id to the DB A in the memb\_ids column and, also write to the DB D.



3\. record the user's achievements with the date. whenever plan for today is created or edited, or achieved today, write to the user's own row in DB C. use single queries for write as much as possible. hold a local value(say: last\_date) to have the day whose Achievement had been last uploaded to DB C's achieved column. check the local storage for achievement recorded beyond the last\_date value(these/this are/is the achievement/s which haven't been uploaded). find out the most recent achievement and write to DB C the date and the achievement of that day as a single write query.



**4. RESOURCE SHARING:** if a user wants to share a resource to any channels or any group, first take all the resource related metadatas from the user and then, check the current list of total unique user\_ids. if any use to whom a sharing is to be done is not present in the current list, then add them to the list and proceed. for sharing with channels, write to the user's own personal row in DB B's personal table. if sharing to groups, write to the DB B's group table. make sure to delete the least recent one if total objects in the column exceed 150



**5. DBTS AND ANS:** if the user asks a doubt on any resource, check if any AI is connected. if yes, give two options 'Ask AI' or 'Ask Friends'. if not, only 'Ask Friends'. if they ask friends, then, upload the doubt(180char) to the doubts\_and\_answers column of the DB E corresponding to the group\_id and the user\_id. make sure the delete the least recent object in the column if the total objects exceed 40. the top level of any item/object in this column is a UTC timestamp. the second level is the metadata level:

whether the item is an answer or a doubt.

if doubt, the other things in the second level:

type=dbt

resource\_id

user\_id

dbt\_id(8 characters)

dbt\_value

if an answer to a doubt(300 char), the other things in the second level:

type=ans

dbt\_id

user\_id

ans\_id(7 characters)

ans\_value



###### **use this turso command to update the turso DB command:**

UPDATE groups

SET doubts\_and\_answers = json\_insert(

&#x20; doubts\_and\_answers,

&#x20; '$\[#]',

&#x20; json('{"1717840800": {"type":"doubt", ...}}')

)

WHERE group\_id = ?







**6. NOTICE:** if a user wants to add a notice, then take the notice value and add to the turso group or channel table's notices column. the top level of the object will be the UTC timestamp and the second level would be the user id who uploaded, the heading, the body of the notice(total notice length=180 chars). make sure to delete the least recent object if the total of objects exceed 12







###### **A local DB for Networking:**

Table: current\_channels, current\_groups

stores infos about current groups and channels











###### **On internet connection availability(only after 150mins), check for these:**

1. retrieve the list of all requesters and group joining requests from the D DB. check against the current local db if the channels or groups are already present. if yes, don't re-add them. if not, add them to the local current channels and groups DB including the total list f unique user\_ids list. if joining the group, write to memb\_ids column in DB A.



2\. Display the current channels and groups with the local data available in the networking page. with each of these cards, show the most recent activity in those respective cards fetching the recent activity from the local DBs.



3\. in the background, retrieve from the local storage the list of channels and groups. make read requests to these groups and channels to DB B's group and personal columns for any resource updates or any



4\. give options to change group names and if a user tries to change, live check the permission for that group in DB A.







###### **poll every 150 hrs:**













\------------------------------------------------------------------------------



DBs:

#### 

#### **A:**

Table Name: grp-data

Columns:   grp\_id(text)  | grp\_name(text) |  syllabus  |  curr\_adm\_id(text)  |  adm\_updated\_at(timestamp)  |  memb\_ids(json)  |  can\_oth\_join\_oth(boolean)  |  can\_oth\_rem\_oth(boolean)  | can\_oth\_chng\_grp\_nam\_and\_dp(boolean)  |  recent\_activities(json)70  |  res\_sharing\_location













#### **B:(replicate across 3 DBs)**



Table Name: personal

Columns:  user\_id  |  resources  |







Table Name: group

Columns:  grp\_id  |  resources  |













#### **C:**

Table Name: personal

Columns:  user\_id(primary key)  |  plan(json) |  overall\_score(text)  |  last\_6\_syllabus\_updts(json)















#### **D:**

Table Name: new\_chann\_or\_grp\_reqest

Columns:   user\_id  |  requester\_id  |  group\_joining\_reqs(with the requester\_id after, comma separated)







#### **E:**

Table Name: group

Columns: grp\_id  |  doubts\_and\_answers  |  notices



Table Name: channel

Columns: user\_id  |  doubts\_and\_answers  |  notices

