

let activeGroupMembers = new Map();  // though using here, but not using in front end

export const initializeGroupChat = (io,socket)=>{

    socket.on("group:join", ({ groupId, userId,name}) => {

        activeGroupMembers.set(userId, socket.id);
        let room = `group_${groupId}`;
        socket.join(room);
        console.log(`User ${userId} joined room ${room}`);

        socket.to(room).emit("group:memberActive", { groupId, userId,name});
        io.emit("activeMembers", [...activeGroupMembers.keys()]);

    });

    socket.on("group:leave", ({ groupId, userId}) => {
        const room = `group_${groupId}`;
        socket.leave(room);
     
        socket.to(room).emit("group:memberInactive", { groupId, userId});
        io.emit("activeMembers", [...activeGroupMembers.keys()]);
    });
}