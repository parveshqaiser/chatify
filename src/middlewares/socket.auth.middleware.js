
import jwt from "jsonwebtoken";

const socketAuthentication = (socket, next) => {
    try {
        
        let token = socket.handshake.auth?.token;  // token set in frontend in this pattern

        if (!token) {
            return next(new Error("Unauthorized User"));
        }

        let decode = jwt.verify(
            token,
            process.env.JWT_SECRET_KEY
        );

        socket.data.user = decode;
        next();

    } catch (error) {
        next(new Error("Invalid or expired token"));
    }
};

export default socketAuthentication;
